import crypto from 'node:crypto';
import type { ServerWsMessage } from '../src/types.js';
import {
  getLatestRelayEventId,
  getRelayEventsSince,
  insertRelayEvent,
  pruneRelayEvents,
} from './db.js';

type BusHandler = (matchId: string, payload: ServerWsMessage) => void;

const RELAY_POLL_INTERVAL_MS = 250;
const RELAY_PRUNE_INTERVAL_MS = 60_000;
const RELAY_KEEP_ROWS = 500;

/**
 * Redis-free WebSocket broadcast bus combining:
 * 1. Instant in-process dispatch (0ms local fan-out to connected sockets).
 * 2. Lightweight SQLite WAL event relay (`ws_events` table) so multiple Node
 *    processes sharing the same database file stay in sync with zero external
 *    broker, zero Redis dependency, and zero extra environment variables.
 */
export class BroadcastBus {
  private handlers = new Set<BusHandler>();
  private readonly instanceId = crypto.randomUUID();
  private lastRelayId = 0;
  private pollTimer: NodeJS.Timeout | null = null;
  private pruneTimer: NodeJS.Timeout | null = null;
  private started = false;
  private relayEnabled: boolean;

  constructor(options?: { enableRelay?: boolean }) {
    this.relayEnabled = options?.enableRelay ?? true;
  }

  public get mode(): 'memory' | 'sqlite-wal' {
    return this.relayEnabled && this.started ? 'sqlite-wal' : 'memory';
  }

  public getStatus(): { mode: 'memory' | 'sqlite-wal'; relayEnabled: boolean } {
    return {
      mode: this.mode,
      relayEnabled: this.relayEnabled,
    };
  }

  public async init(): Promise<void> {
    if (this.started) return;
    this.started = true;

    if (!this.relayEnabled) {
      return;
    }

    try {
      this.lastRelayId = getLatestRelayEventId();
    } catch (err) {
      console.warn(
        '[bus] SQLite relay unavailable; running strictly in in-memory mode:',
        err instanceof Error ? err.message : err
      );
      this.relayEnabled = false;
      return;
    }

    this.pollTimer = setInterval(() => {
      this.pollPeerEvents();
    }, RELAY_POLL_INTERVAL_MS);
    this.pollTimer.unref();

    this.pruneTimer = setInterval(() => {
      try {
        pruneRelayEvents(RELAY_KEEP_ROWS);
      } catch {
        // Non-fatal cleanup error
      }
    }, RELAY_PRUNE_INTERVAL_MS);
    this.pruneTimer.unref();

    console.log('[bus] Broadcast bus ready (in-memory + SQLite WAL event relay).');
  }

  private pollPeerEvents(): void {
    if (!this.relayEnabled) return;
    try {
      // Advance cursor over our own writes too so the scan window stays tiny
      const maxId = getLatestRelayEventId();
      if (maxId <= this.lastRelayId) return;

      const peerEvents = getRelayEventsSince(this.lastRelayId, this.instanceId, 100);
      for (const evt of peerEvents) {
        if (evt.id > this.lastRelayId) {
          this.lastRelayId = evt.id;
        }
        try {
          const payload = JSON.parse(evt.payloadJson) as ServerWsMessage;
          this.dispatchLocal(evt.matchId, payload);
        } catch {
          // Ignore malformed relay row
        }
      }
      if (maxId > this.lastRelayId && peerEvents.length < 100) {
        this.lastRelayId = maxId;
      }
    } catch {
      // Keep local in-memory broadcasting uninterrupted on transient read contention
    }
  }

  private dispatchLocal(matchId: string, payload: ServerWsMessage): void {
    for (const handler of this.handlers) {
      handler(matchId, payload);
    }
  }

  subscribe(handler: BusHandler): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
    };
  }

  publish(matchId: string, payload: ServerWsMessage): void {
    // 1. Always deliver immediately to local WebSocket clients
    this.dispatchLocal(matchId, payload);

    // 2. Relay non-ephemeral events to peer processes via SQLite WAL
    if (!this.relayEnabled || payload.type === 'viewers') {
      return;
    }

    try {
      const id = insertRelayEvent(this.instanceId, matchId, JSON.stringify(payload));
      if (id > this.lastRelayId) {
        // Keep cursor ahead when no peer events lie in between
        const peerAhead = getRelayEventsSince(this.lastRelayId, this.instanceId, 1);
        if (peerAhead.length === 0) {
          this.lastRelayId = id;
        }
      }
    } catch {
      // Never block or break local live delivery if relay insert fails
    }
  }

  public async close(): Promise<void> {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.pruneTimer) {
      clearInterval(this.pruneTimer);
      this.pruneTimer = null;
    }
    this.started = false;
  }
}

export const broadcastBus = new BroadcastBus();
