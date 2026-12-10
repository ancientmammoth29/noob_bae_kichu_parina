/**
 * Cloudflare Worker routing and Durable Object session coordinator core.
 *
 * Kept free of `cloudflare:workers` imports so it can be unit-tested directly
 * under Node.js as well as hosted inside `NightWatchSession` in `worker.js`.
 */

import { NightWatchService } from "./service.js";
import { Answer, Session } from "./session.js";
import { ValidationError, validateEvent } from "./validation.js";

export const MAX_BODY_BYTES = 1024 * 1024; // 1 MiB

const _utf8Decoder = new TextDecoder("utf-8", { fatal: true });

export function jsonResponse(body, status = 200) {
  const baseHeaders = {
    "x-content-type-options": "nosniff",
    "cache-control": "no-store",
  };
  if (body === null || body === undefined) {
    return new Response(null, { status, headers: baseHeaders });
  }
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...baseHeaders,
      "content-type": "application/json; charset=utf-8",
    },
  });
}

/**
 * Edge Worker HTTP entrypoint.
 * - `GET /health` and `GET /` answer immediately at the edge (zero DO hop).
 * - `POST /decide` validates JSON + schema at the edge, then routes to the
 *   Durable Object instance keyed by `session_id` so a night's state is never
 *   split across edge isolates.
 */
export async function handleWorkerFetch(request, env) {
  try {
    const url = new URL(request.url);
    const { pathname } = url;
    const method = request.method.toUpperCase();

    if (pathname === "/health") {
      if (method !== "GET") {
        return jsonResponse({ error: "METHOD_NOT_ALLOWED" }, 405);
      }
      return jsonResponse({ status: "ok" }, 200);
    }

    if (pathname === "/") {
      if (method !== "GET") {
        return jsonResponse({ error: "METHOD_NOT_ALLOWED" }, 405);
      }
      return jsonResponse({ service: "night-watch", status: "ok" }, 200);
    }

    if (pathname === "/decide") {
      if (method !== "POST") {
        return jsonResponse({ error: "METHOD_NOT_ALLOWED" }, 405);
      }

      const contentLen = request.headers.get("content-length");
      if (contentLen && Number(contentLen) > MAX_BODY_BYTES) {
        return jsonResponse({ error: "PAYLOAD_TOO_LARGE" }, 413);
      }

      let rawText;
      try {
        const buf = await request.arrayBuffer();
        if (buf.byteLength > MAX_BODY_BYTES) {
          return jsonResponse({ error: "PAYLOAD_TOO_LARGE" }, 413);
        }
        rawText = _utf8Decoder.decode(buf);
      } catch {
        return jsonResponse({ error: "MALFORMED_JSON" }, 400);
      }

      let event;
      try {
        event = JSON.parse(rawText);
      } catch {
        return jsonResponse({ error: "MALFORMED_JSON" }, 400);
      }

      if (!event || typeof event !== "object" || Array.isArray(event)) {
        return jsonResponse({ error: "MALFORMED_JSON" }, 400);
      }

      let etype;
      try {
        [event, etype] = validateEvent(event);
      } catch (exc) {
        if (exc instanceof ValidationError) {
          return jsonResponse({ error: exc.code }, exc.status);
        }
        throw exc;
      }

      const doNamespace = env.NIGHT_WATCH_SESSION;
      const id = doNamespace.idFromName(event.session_id);
      const stub = doNamespace.get(id);

      return await stub.fetch("https://nightwatch.internal/decide", {
        method: "POST",
        headers: { "content-type": "application/json; charset=utf-8" },
        body: rawText,
      });
    }

    return jsonResponse({ error: "NOT_FOUND" }, 404);
  } catch {
    return jsonResponse({ error: "INTERNAL_ERROR" }, 500);
  }
}

/**
 * Per-session Durable Object state coordinator backed by DO SQLite storage.
 *
 * While requests are active (including during the 1500 ms `gap_timeout_ms`
 * window), the in-memory sequencer handles concurrent bursts in strict `seq`
 * order. Every committed `seq` and given-up `seq` is persisted synchronously
 * to SQLite so that even if Cloudflare evicts an idle DO between events, the
 * full night state (ledger, ruleset, history, idempotency cache, holds) is
 * restored seamlessly on the next request.
 */
export class NightWatchSessionCore {
  constructor(sql) {
    this.sql = sql;
    this._initialized = false;
    this.service = new NightWatchService({
      onSeqCommitted: (
        sess,
        nextSeq,
        seq,
        canonical,
        status,
        body,
        historyEvent,
        inHistory
      ) => {
        this._persistCommit(
          sess,
          nextSeq,
          seq,
          canonical,
          status,
          body,
          historyEvent,
          inHistory
        );
      },
      onSeqGivenUp: (sess, nextSeq) => {
        this._persistMeta(sess, nextSeq);
      },
    });
  }

  _ensureLoaded() {
    if (this._initialized) return;
    this._initialized = true;

    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS session_meta (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        state_json TEXT NOT NULL
      )
    `);
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS session_seqs (
        seq INTEGER PRIMARY KEY,
        canonical TEXT NOT NULL,
        answer_status INTEGER NOT NULL,
        answer_body TEXT NOT NULL,
        event_json TEXT,
        in_history INTEGER NOT NULL
      )
    `);

    const metaRows = this.sql
      .exec("SELECT state_json FROM session_meta WHERE id = 1")
      .toArray();

    if (metaRows.length > 0) {
      const meta = JSON.parse(metaRows[0].state_json);
      const seqRows = this.sql
        .exec(
          "SELECT seq, canonical, answer_status, answer_body, event_json, in_history FROM session_seqs ORDER BY seq ASC"
        )
        .toArray();
      const sess = Session.fromSnapshot(meta, seqRows);
      this.service.restoreSession(sess, meta.next_seq ?? 1);
    }
  }

  _persistMeta(sess, nextSeq) {
    this.sql.exec(
      "INSERT OR REPLACE INTO session_meta (id, state_json) VALUES (1, ?)",
      JSON.stringify(sess.toMetaSnapshot(nextSeq))
    );
  }

  _persistCommit(
    sess,
    nextSeq,
    seq,
    canonical,
    status,
    body,
    historyEvent,
    inHistory
  ) {
    this.sql.exec(
      `INSERT OR REPLACE INTO session_seqs
       (seq, canonical, answer_status, answer_body, event_json, in_history)
       VALUES (?, ?, ?, ?, ?, ?)`,
      seq,
      canonical,
      status,
      JSON.stringify(body),
      historyEvent ? JSON.stringify(historyEvent) : null,
      inHistory ? 1 : 0
    );
    this._persistMeta(sess, nextSeq);
  }

  async handleValidated(event, etype) {
    this._ensureLoaded();
    return this.service.handleValidated(event, etype);
  }

  async handleRaw(rawBody) {
    this._ensureLoaded();
    return this.service.handle(rawBody);
  }

  async fetch(request) {
    try {
      this._ensureLoaded();
      const url = new URL(request.url);
      if (url.pathname === "/decide" && request.method.toUpperCase() === "POST") {
        const buf = await request.arrayBuffer();
        if (buf.byteLength > MAX_BODY_BYTES) {
          return jsonResponse({ error: "PAYLOAD_TOO_LARGE" }, 413);
        }
        const answer = await this.service.handle(new Uint8Array(buf));
        return jsonResponse(answer.body, answer.status);
      }

      return jsonResponse({ error: "NOT_FOUND" }, 404);
    } catch {
      return jsonResponse({ error: "INTERNAL_ERROR" }, 500);
    }
  }
}
