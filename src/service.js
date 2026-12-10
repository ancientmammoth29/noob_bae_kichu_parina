/**
 * The Night Watch service: session orchestration, ordering, gap timeout, idempotency.
 */

import { compileRuleset } from "./compiler.js";
import { MONEY_IN_TYPES, MONEY_OUT_TYPES } from "./keywords.js";
import { ACK_BODY, Answer, Session } from "./session.js";
import { ValidationError, validateEvent } from "./validation.js";

export const DEFAULT_GAP_TIMEOUT_MS = 1500;
export const MAX_SEQ_GAP = 10000;
export const MAX_PENDING_PER_SESSION = 10000;

const _utf8Decoder = new TextDecoder("utf-8", { fatal: true });

function _sortValue(value) {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(_sortValue);
  }
  const sorted = Object.create(null);
  const keys = Object.keys(value).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  for (const k of keys) {
    const v = value[k];
    if (v !== undefined) {
      Object.defineProperty(sorted, k, {
        value: _sortValue(v),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
  }
  return sorted;
}

/**
 * Canonical JSON of an event for duplicate detection.
 * `received_at` is excluded: it is network arrival time.
 */
export function canonicalPayload(event) {
  const stripped = Object.create(null);
  for (const [k, v] of Object.entries(event)) {
    if (k !== "received_at") {
      Object.defineProperty(stripped, k, {
        value: v,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
  }
  return JSON.stringify(_sortValue(stripped));
}

export class Store {
  constructor() {
    this.sessions = new Map();
  }

  get(sessionId) {
    return this.sessions.get(sessionId) ?? null;
  }

  create(sessionId) {
    const sess = new Session(sessionId);
    this.sessions.set(sessionId, sess);
    return sess;
  }
}

class Runtime {
  constructor(sessionId, nextSeq = 1) {
    this.sessionId = sessionId;
    this.pending = new Map(); // seq -> { event, etype, resolve, reject }
    this.nextSeq = nextSeq;
    this.running = false;
    this._wakeupNotify = null;
  }

  wakeup() {
    if (this._wakeupNotify) {
      const fn = this._wakeupNotify;
      this._wakeupNotify = null;
      fn();
    }
  }
}

export class NightWatchService {
  /**
   * @param {{ onSeqCommitted?: Function, onSeqGivenUp?: Function }} [persistence]
   */
  constructor(persistence = null) {
    this.store = new Store();
    this._rt = new Map();
    this._persistence = persistence;
  }

  /**
   * Restore a previously persisted session (e.g. Durable Object wakeup).
   * @param {Session} sess
   * @param {number} nextSeq
   */
  restoreSession(sess, nextSeq) {
    this.store.sessions.set(sess.session_id, sess);
    const rt = new Runtime(sess.session_id, nextSeq);
    this._rt.set(sess.session_id, rt);
  }

  async handle(rawBody) {
    let rawText;
    try {
      if (typeof rawBody === "string") {
        rawText = rawBody;
      } else if (
        rawBody instanceof Uint8Array ||
        rawBody instanceof ArrayBuffer
      ) {
        rawText = _utf8Decoder.decode(rawBody);
      } else {
        return new Answer(400, { error: "MALFORMED_JSON" });
      }
    } catch {
      return new Answer(400, { error: "MALFORMED_JSON" });
    }

    let event;
    try {
      event = JSON.parse(rawText);
    } catch {
      return new Answer(400, { error: "MALFORMED_JSON" });
    }

    if (!event || typeof event !== "object" || Array.isArray(event)) {
      return new Answer(400, { error: "MALFORMED_JSON" });
    }

    let etype;
    try {
      [event, etype] = validateEvent(event);
    } catch (exc) {
      if (exc instanceof ValidationError) {
        return new Answer(exc.status, { error: exc.code });
      }
      throw exc;
    }

    return this.handleValidated(event, etype);
  }

  async handleValidated(event, etype) {
    const sessionId = event.session_id;
    const seq = event.seq;

    let sess = this.store.get(sessionId);
    if (!sess) {
      if (etype === "SESSION_START") {
        sess = this.store.create(sessionId);
      } else {
        return new Answer(400, { error: "UNKNOWN_SESSION" });
      }
    }

    let rt = this._rt.get(sessionId);
    if (!rt) {
      rt = new Runtime(sessionId, sess.next_seq || 1);
      this._rt.set(sessionId, rt);
    }

    // ---- duplicate / mismatch / stale ------------------------------------
    const stored = sess.seen_payloads.get(seq);
    if (stored !== undefined) {
      if (stored === canonicalPayload(event)) {
        const prior = sess.answers.get(seq);
        if (prior !== undefined) {
          return new Answer(prior.status, prior.body);
        }
        return new Answer(422, { error: "COMPILATION_FAILED" });
      }
      return new Answer(409, { error: "PAYLOAD_MISMATCH" });
    }

    if (sess.given_up_seqs.has(seq)) {
      return new Answer(409, { error: "STALE_SEQ" });
    }

    if (seq < rt.nextSeq && !sess.seen_payloads.has(seq)) {
      return new Answer(409, { error: "STALE_SEQ" });
    }

    if (seq - rt.nextSeq > MAX_SEQ_GAP) {
      return new Answer(400, { error: "INVALID_FIELD" });
    }
    if (!rt.pending.has(seq) && rt.pending.size >= MAX_PENDING_PER_SESSION) {
      return new Answer(400, { error: "INVALID_FIELD" });
    }

    // ---- enqueue ---------------------------------------------------------
    const promise = new Promise((resolve, reject) => {
      rt.pending.set(seq, { event, etype, resolve, reject });
    });

    rt.wakeup();
    if (!rt.running) {
      rt.running = true;
      this._sequencer(rt, sess);
    }

    const [status, body] = await promise;
    return new Answer(status, body);
  }

  // ------------------------------------------------------------------
  // Sequencer
  // ------------------------------------------------------------------

  async _sequencer(rt, sess) {
    try {
      while (true) {
        if (rt.pending.size === 0) {
          rt.running = false;
          if (rt.pending.size === 0) return;
          rt.running = true;
          continue;
        }

        const target = rt.nextSeq;
        let entry = rt.pending.get(target);

        if (!entry) {
          let timeoutMs = DEFAULT_GAP_TIMEOUT_MS;
          if (sess.config && typeof sess.config.gap_timeout_ms === "number") {
            timeoutMs = sess.config.gap_timeout_ms;
          }
          const arrived = await this._awaitSeq(rt, target, timeoutMs);
          if (!arrived) {
            sess.given_up_seqs.add(target);
            sess.given_up_at.set(target, performance.now());
            rt.nextSeq = target + 1;
            sess.next_seq = rt.nextSeq;
            if (this._persistence && this._persistence.onSeqGivenUp) {
              this._persistence.onSeqGivenUp(sess, rt.nextSeq);
            }
            continue;
          }
        }

        entry = rt.pending.get(target);
        if (!entry) {
          rt.nextSeq = target + 1;
          sess.next_seq = rt.nextSeq;
          continue;
        }

        rt.pending.delete(target);
        rt.nextSeq = target + 1;
        sess.next_seq = rt.nextSeq;

        const { event, etype, resolve } = entry;
        const historyBefore = sess.history.length;
        const [status, body] = this._evaluate(sess, event, etype);
        const canonical = canonicalPayload(event);
        sess.seen_payloads.set(target, canonical);
        sess.answers.set(target, { status, body });

        if (this._persistence && this._persistence.onSeqCommitted) {
          const inHistory = sess.history.length > historyBefore;
          this._persistence.onSeqCommitted(
            sess,
            rt.nextSeq,
            target,
            canonical,
            status,
            body,
            inHistory ? event : null,
            inHistory
          );
        }

        resolve([status, body]);
      }
    } catch (exc) {
      for (const item of rt.pending.values()) {
        item.reject(exc);
      }
      rt.pending.clear();
      rt.running = false;
    }
  }

  async _awaitSeq(rt, target, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (true) {
      if (rt.pending.has(target) || rt.nextSeq > target) {
        return true;
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        return false;
      }
      const woke = await new Promise((resolve) => {
        let settled = false;
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          rt._wakeupNotify = null;
          resolve(false);
        }, remaining);
        rt._wakeupNotify = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(true);
        };
      });
      if (!woke) {
        return rt.pending.has(target) || rt.nextSeq > target;
      }
    }
  }

  // ------------------------------------------------------------------
  // Event evaluation
  // ------------------------------------------------------------------

  _evaluate(sess, event, etype) {
    if (etype === "SESSION_START") {
      this._initSession(sess, event);
      this._record(sess, event);
      if (sess.ruleset_failed) {
        return [422, { error: "COMPILATION_FAILED" }];
      }
      return [200, { ...ACK_BODY }];
    }

    if (etype === "RULES_UPDATE") {
      let compiled;
      try {
        compiled = compileRuleset(event.rules);
      } catch {
        return [422, { error: "COMPILATION_FAILED" }];
      }
      sess.ruleset = compiled;
      sess.ruleset_failed = false;
      return [200, { ...ACK_BODY }];
    }

    if (etype === "ANALYST_VERDICT") {
      sess.applyVerdict(event);
      this._record(sess, event);
      return [200, { ...ACK_BODY }];
    }

    if (etype === "BENEFICIARY_ADD") {
      sess.beneficiary_adds.push(event);
    }

    if (MONEY_OUT_TYPES.has(etype) || MONEY_IN_TYPES.has(etype)) {
      const problem = this._checkAccount(sess, event, etype);
      if (problem !== null) return problem;
      const answer = sess.decide(event);
      this._record(sess, event);
      return [answer.status, answer.body];
    }

    this._record(sess, event);
    return [200, { ...ACK_BODY }];
  }

  _checkAccount(sess, event, etype) {
    const accountId = event.account_id;
    if (!Object.hasOwn(sess.accounts, accountId)) {
      return [400, { error: "UNKNOWN_ACCOUNT" }];
    }
    if (etype === "TRANSFER" && event.rail === "INTERNAL") {
      const cp = event.counterparty || {};
      const cpAccount = cp.account_id;
      if (!Object.hasOwn(sess.accounts, cpAccount)) {
        return [400, { error: "UNKNOWN_ACCOUNT" }];
      }
    }
    return null;
  }

  _record(sess, event) {
    sess.history.push({ event });
    sess.seen_events.set(event.seq, event);
    sess.processed_seqs.add(event.seq);
  }

  _initSession(sess, event) {
    const config = event.config;
    sess.config = config;
    sess.hold_capacity_per_hour = config.hold_capacity_per_hour ?? 5;
    for (const acct of config.accounts || []) {
      sess.accounts[acct.account_id] = {
        account_id: acct.account_id,
        customer_id: acct.customer_id ?? null,
        balance: acct.balance ?? 0,
        frozen: false,
      };
    }
    try {
      sess.ruleset = compileRuleset(config.rules || {});
      sess.ruleset_failed = false;
    } catch {
      sess.ruleset = null;
      sess.ruleset_failed = true;
    }
  }
}
