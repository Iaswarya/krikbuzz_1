# Krikbuzz Live

Real-time cricket match centre with WebSocket live fan-out, gap-free sequence replay, over-by-over run predictions with automatic scoring and leaderboard, rate-limited AI-moderated fan chat, grounded AI commentary and Q&A, voice input, wicket notifications, and offline-capable PWA scorecard caching.

## Quick start

```bash
npm install
npm run dev      # Starts Express + WebSocket + Vite + demo simulator on http://localhost:3000
npm test         # Runs cricket scoring, extras, prediction & fact-sheet unit tests
npm run build    # Builds client bundle (dist/) and server bundle (dist/server.js)
npm start        # Runs production build on http://localhost:3000
```

## Environment Variables

Copy `.env.example` to `.env` for local self-hosting:

| Variable | Status | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | Required for live AI Q&A & commentary | Server-side Gemini API key. When absent or quota-limited, live match updates keep running and ball commentary uses deterministic grounded text. |
| `ADMIN_PASSCODE` | Optional (recommended in production) | Required to provision admin accounts via `POST /api/auth/claim-admin` when set. If unset, a single first-run admin account can be claimed and then locks automatically. |
| `DATABASE_URL` | Optional | SQLite path override (`file:./data/krikbuzz.db` or `sqlite:./data/krikbuzz.db`). Defaults to `./data/krikbuzz.db`. |
| `JWT_SECRET` | Optional (recommended in production) | HMAC-SHA256 signing secret (16+ chars). Falls back to an ephemeral in-memory random secret per boot when unset. |
| `PORT` | Optional | HTTP/WebSocket port (defaults to `3000` if unset; `.env.example` sets `5000`). |
| `NODE_ENV` | Optional | `development` or `production`. |

## Required API & WebSocket Contract

- `GET /api/health` → `{ "status": "ok" }`
- `POST /api/auth/signup` `{ email, password, name }` → `201` `{ token, user }` (role forced to `fan`)
- `POST /api/auth/login` `{ email, password }` → `200` `{ token, user }`
- `GET /api/auth/me` (Bearer token) → `{ user }`
- `POST /api/auth/claim-admin` → first-run admin account setup (locks once claimed or requires `ADMIN_PASSCODE`)
- `GET /api/matches` → `{ matches: [...] }` (includes always-live match `demo`)
- `GET /api/matches/:id` → match details, computed scorecard, AI innings summaries, recent balls
- `GET /api/matches/:id/balls?since=<seq>` → `{ balls: [...] }` strictly after `seq`, ordered ascending
- `WS /ws?matchId=<id>&since=<seq>` → replays missed balls in ascending `seq` order before flushing live frames (`type: "ball"`, increasing integer `seq`)
- `POST /api/matches/:id/predictions` (Bearer auth) `{ innings, over, bucket }` where `bucket` is `0-5`, `6-10`, or `11+`
- `GET /api/matches/:id/leaderboard` → `{ leaderboard: [...] }`
- `GET /api/matches/:id/chat` → recent chat messages
- `POST /api/matches/:id/chat` (Bearer auth) `{ text }` → 5 msgs / 10s rate limit (`429`), AI moderation blocks abuse (`422`)
- `POST /api/matches/:id/ask` `{ question }` → grounded `{ answer, refused, generatedAt, dataPoints }`
- `POST /api/matches/:id/simulate` (admin only, `401`/`403` otherwise)

## Architecture Walkthrough Notes

### 1. How a reconnecting fan gets every missed ball without gaps or duplicates
Every delivery persisted in SQLite gets a strictly increasing integer `seq` primary key `(match_id, seq)`. On reconnect, the client connects to `/ws?matchId=<id>&since=<lastSeq>`. The server places the socket in a `replaying` state with an in-memory per-client `buffer`, queries `SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC`, streams every missed delivery in order, then atomically flips `replaying = false` and flushes any live balls buffered during replay that satisfy `seq > lastSentSeq`. On the client, deliveries are stored in a `Map<seq, BallEvent>` so duplicate frames are harmless and order is always canonical.

### 2. How the AI is stopped from inventing stats
The LLM never computes cricket math or reads raw conversation memory. On every `POST /api/matches/:id/ask` call, `server/cricket.ts` deterministically reduces the persisted SQLite deliveries into an authoritative `MatchFactSheet` JSON (totals, overs from legal balls only, run rate, required rate, batting/bowling cards, fall of wickets, over-by-over breakdown, last 12 balls). Gemini (`gemini-helium`) receives strictly that JSON with hard system rules to quote exact numbers and return `{ answer, refused: true }` whenever the question cannot be answered from the stored match facts (such as weather, umpires, career stats, or future predictions). Ball commentary is generated asynchronously *after* the ball is written and broadcast so AI latency never delays the live feed.

### 3. What breaks first at 100,000 concurrent fans (and how to scale)
1. **Single-node WebSocket fan-out & memory/FD limits**: One Node process running `JSON.stringify` and writing sequentially to 100k sockets saturates the event loop and NIC. Out of the box, Krikbuzz Live uses an in-memory + SQLite WAL event relay (`server/bus.ts`, `ws_events` table) so multiple local worker processes stay synced with zero Redis dependency. At 100k+ fans across hosts, swap the `BroadcastBus` adapter for PostgreSQL `LISTEN/NOTIFY`, NATS, or Kafka, pre-serialize each broadcast frame once per node, and use backpressure-aware batching.
2. **SQLite single-writer lock & connection spikes**: Concurrent prediction writes, chat messages, and reconnect replay reads hit disk contention. Solution: move primary storage to PostgreSQL (with PgBouncer) plus an in-memory edge cache / ring buffer per gateway node so hot reconnect replays rarely touch the primary database.
3. **Reconnect thundering herd**: After a network blip, 100k clients reconnecting simultaneously can overwhelm the WS upgrade path. Solution: exponential backoff with jitter on the client (already implemented in `useMatchStream.ts`), edge HTTP caching for `/api/matches/:id/balls?since=...` buckets, and admission control on upgrades.
4. **LLM rate limits on chat moderation & Ask the Match**: Move moderation/Q&A behind queued workers, cache identical "Ask" questions keyed by `(matchId, latestSeq, normalizedQuestion)`, and apply a fast deterministic pre-filter before hitting Gemini (already implemented in `server/gemini.ts`).
