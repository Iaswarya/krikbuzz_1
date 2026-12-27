import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type { ServerWsMessage } from '../src/types.js';
import { broadcastBus } from './bus.js';
import { computeMatchScorecard } from './cricket.js';
import {
  getBallsForCycle,
  getBallsSince,
  getInningsSummaries,
  getMatch,
} from './db.js';

interface ClientSession {
  ws: WebSocket;
  matchId: string;
  replaying: boolean;
  lastSentSeq: number;
  buffer: ServerWsMessage[];
  alive: boolean;
}

const rooms = new Map<string, Set<ClientSession>>();

function getRoom(matchId: string): Set<ClientSession> {
  let room = rooms.get(matchId);
  if (!room) {
    room = new Set();
    rooms.set(matchId, room);
  }
  return room;
}

function safeSend(ws: WebSocket, msg: ServerWsMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

export function getMatchViewerCount(matchId: string): number {
  return rooms.get(matchId)?.size ?? 0;
}

function broadcastViewerCount(matchId: string): void {
  const count = getMatchViewerCount(matchId);
  const room = rooms.get(matchId);
  if (!room) return;
  const payload = JSON.stringify({ type: 'viewers', matchId, viewers: count } satisfies ServerWsMessage);
  for (const client of room) {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(payload);
    }
  }
}

function deliverToRoom(matchId: string, msg: ServerWsMessage): void {
  const room = rooms.get(matchId);
  if (!room || room.size === 0) return;

  const enriched: ServerWsMessage =
    msg.type === 'sync'
      ? { ...msg, viewers: room.size }
      : msg;

  const serialized = JSON.stringify(enriched);

  for (const client of room) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;

    if (client.replaying) {
      client.buffer.push(enriched);
      continue;
    }

    // Deduplicate ball messages strictly by increasing seq
    if (enriched.type === 'ball') {
      if (enriched.seq <= client.lastSentSeq) continue;
      client.lastSentSeq = enriched.seq;
    }

    client.ws.send(serialized);
  }
}

let busSubscribed = false;

export function attachWebSocketHub(httpServer: HttpServer): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });

  if (!busSubscribed) {
    busSubscribed = true;
    broadcastBus.subscribe((matchId, payload) => {
      deliverToRoom(matchId, payload);
    });
  }

  httpServer.on('upgrade', (request, socket, head) => {
    try {
      const host = request.headers.host || 'localhost:3000';
      const url = new URL(request.url || '/', `http://${host}`);
      if (url.pathname !== '/ws') {
        // Leave non-/ws upgrades untouched (e.g., if Vite or other tooling ever opens one)
        return;
      }

      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request, url);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws: WebSocket, _req: unknown, url?: URL) => {
    const matchId = url?.searchParams.get('matchId') || 'demo';
    const sinceParam = url?.searchParams.get('since');
    const sinceSeq =
      sinceParam !== null && sinceParam !== '' && Number.isFinite(Number(sinceParam))
        ? Math.max(0, Math.floor(Number(sinceParam)))
        : 0;

    const match = getMatch(matchId);
    if (!match) {
      ws.close(1008, `Unknown matchId: ${matchId}`);
      return;
    }

    const session: ClientSession = {
      ws,
      matchId,
      replaying: true,
      lastSentSeq: sinceSeq,
      buffer: [],
      alive: true,
    };

    const room = getRoom(matchId);
    room.add(session);

    ws.on('pong', () => {
      session.alive = true;
    });

    ws.on('close', () => {
      room.delete(session);
      if (room.size === 0) {
        rooms.delete(matchId);
      } else {
        broadcastViewerCount(matchId);
      }
    });

    ws.on('error', () => {
      room.delete(session);
    });

    ws.on('message', (raw) => {
      try {
        const parsed = JSON.parse(String(raw)) as { type?: string };
        if (parsed.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
        }
      } catch {
        // Ignore malformed client frames
      }
    });

    // Replay missed balls strictly in ascending seq order BEFORE live buffered frames
    try {
      const missedBalls = getBallsSince(matchId, sinceSeq, 1000);
      const currentMatch = getMatch(matchId)!;
      const cycleBalls = getBallsForCycle(matchId, currentMatch.cycle);
      const scorecard = computeMatchScorecard(currentMatch, cycleBalls);
      const summaries = getInningsSummaries(matchId, currentMatch.cycle);

      let replayedCount = 0;
      for (const ball of missedBalls) {
        if (ball.seq > session.lastSentSeq) {
          safeSend(ws, {
            type: 'ball',
            matchId,
            seq: ball.seq,
            ball,
            scorecard,
          });
          session.lastSentSeq = ball.seq;
          replayedCount += 1;
        }
      }

      // Flush any live events buffered during replay
      const buffered = session.buffer.splice(0, session.buffer.length);
      session.replaying = false;

      for (const msg of buffered) {
        if (msg.type === 'ball') {
          if (msg.seq <= session.lastSentSeq) continue;
          session.lastSentSeq = msg.seq;
        }
        safeSend(ws, msg);
      }

      safeSend(ws, {
        type: 'connected',
        matchId,
        latestSeq: currentMatch.latestSeq,
        replayedCount,
        viewers: room.size,
      });

      safeSend(ws, {
        type: 'sync',
        matchId,
        latestSeq: currentMatch.latestSeq,
        scorecard,
        summaries,
        viewers: room.size,
      });

      broadcastViewerCount(matchId);
    } catch (err) {
      console.error('[ws] replay error:', err);
      session.replaying = false;
    }
  });

  // Periodic heartbeat keeps mobile connections healthy behind proxies
  const heartbeat = setInterval(() => {
    for (const room of rooms.values()) {
      for (const client of room) {
        if (!client.alive) {
          client.ws.terminate();
          room.delete(client);
          continue;
        }
        client.alive = false;
        if (client.ws.readyState === WebSocket.OPEN) {
          client.ws.ping();
        }
      }
    }
  }, 25000);

  wss.on('close', () => {
    clearInterval(heartbeat);
  });

  return wss;
}
