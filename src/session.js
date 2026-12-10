/**
 * Per-session state: ledger, history, ruleset, and the decision pipeline.
 */

import { collectFacts } from "./factmap.js";
import { FeatureEngine, parseTs } from "./features.js";
import {
  BUILTIN_FACTS,
  DECISION_SEVERITY,
  FEATURES,
  MONEY_IN_TYPES,
  MONEY_OUT_TYPES,
  BENEFICIARY_FIELDS,
  COUNTERPARTY_FIELDS,
  CUSTOMER_FIELDS,
  FLAT_EVENT_FIELDS,
  MERCHANT_FIELDS,
} from "./keywords.js";

export const ACK_BODY = {
  decision: "ACK",
  reason_codes: ["NONE"],
  matched_rules: [],
  actions: [],
};

export class SessionError extends Error {
  constructor(status, code) {
    super(code);
    this.name = "SessionError";
    this.status = status;
    this.code = code;
  }
}

export class Answer {
  constructor(status, body = null, code = null) {
    this.status = status;
    this.body = body;
    this.code = code;
  }
}

function _toNullProtoDict(src) {
  const out = Object.create(null);
  if (src && typeof src === "object" && !Array.isArray(src)) {
    for (const [k, v] of Object.entries(src)) {
      Object.defineProperty(out, k, {
        value: v,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
  }
  return out;
}

export class Session {
  constructor(sessionId) {
    this.session_id = sessionId;

    // --- configuration ---
    this.config = null;
    this.accounts = Object.create(null); // account_id -> { account_id, customer_id, balance, frozen }
    this.ruleset = null; // compiled ruleset
    this.ruleset_failed = false;

    // --- event bookkeeping ---
    this.history = []; // processed, valid events: [{ event }]
    this.answers = new Map(); // seq -> { status, body }
    this.seen_payloads = new Map(); // seq -> canonical JSON string
    this.processed_seqs = new Set();
    this.given_up_seqs = new Set();
    this.given_up_at = new Map(); // seq -> timestamp ms
    this.seen_events = new Map(); // seq -> raw event
    this.next_seq = 1;
    this.ended = false;

    // --- fraud bookkeeping ---
    this.fraud_payees = Object.create(null);
    this.beneficiary_adds = [];
    this.holds = new Map(); // seq -> open/closed hold record
    this.resolved_holds = new Set();

    // --- hold capacity ---
    this.hold_capacity_per_hour = 5;
    this.holds_used_by_hour = new Map(); // hour -> count

    this.created_at = new Date().toISOString();
  }

  /**
   * Export mutable metadata (excluding large event/seq tables) for SQLite DO persistence.
   */
  toMetaSnapshot(runtimeNextSeq) {
    return {
      session_id: this.session_id,
      config: this.config,
      accounts: this.accounts,
      ruleset: this.ruleset,
      ruleset_failed: this.ruleset_failed,
      given_up_seqs: Array.from(this.given_up_seqs),
      given_up_at: Array.from(this.given_up_at.entries()),
      next_seq: runtimeNextSeq ?? this.next_seq,
      ended: this.ended,
      fraud_payees: this.fraud_payees,
      beneficiary_adds: this.beneficiary_adds,
      holds: Array.from(this.holds.entries()),
      resolved_holds: Array.from(this.resolved_holds),
      hold_capacity_per_hour: this.hold_capacity_per_hour,
      holds_used_by_hour: Array.from(this.holds_used_by_hour.entries()),
      created_at: this.created_at,
    };
  }

  /**
   * Rehydrate a Session from SQLite DO metadata + seq rows.
   */
  static fromSnapshot(meta, seqRows) {
    const sess = new Session(meta.session_id);
    sess.config = meta.config ?? null;
    sess.accounts = _toNullProtoDict(meta.accounts);
    sess.ruleset = meta.ruleset ?? null;
    sess.ruleset_failed = Boolean(meta.ruleset_failed);
    sess.given_up_seqs = new Set(meta.given_up_seqs || []);
    sess.given_up_at = new Map(meta.given_up_at || []);
    sess.next_seq = meta.next_seq ?? 1;
    sess.ended = Boolean(meta.ended);
    sess.fraud_payees = _toNullProtoDict(meta.fraud_payees);
    sess.beneficiary_adds = meta.beneficiary_adds ?? [];
    sess.holds = new Map(meta.holds || []);
    sess.resolved_holds = new Set(meta.resolved_holds || []);
    sess.hold_capacity_per_hour = meta.hold_capacity_per_hour ?? 5;
    sess.holds_used_by_hour = new Map(meta.holds_used_by_hour || []);
    sess.created_at = meta.created_at ?? sess.created_at;

    for (const row of seqRows) {
      const seq = row.seq;
      sess.seen_payloads.set(seq, row.canonical);
      sess.answers.set(seq, {
        status: row.answer_status,
        body: JSON.parse(row.answer_body),
      });
      if (row.event_json) {
        const ev = JSON.parse(row.event_json);
        sess.seen_events.set(seq, ev);
        if (row.in_history) {
          sess.history.push({ event: ev });
          sess.processed_seqs.add(seq);
        }
      }
    }

    return sess;
  }

  // ------------------------------------------------------------------
  // Ledger
  // ------------------------------------------------------------------

  _account(accountId) {
    let acct = Object.hasOwn(this.accounts, accountId)
      ? this.accounts[accountId]
      : undefined;
    if (!acct) {
      acct = {
        account_id: accountId,
        customer_id: null,
        balance: 0,
        frozen: false,
      };
      this.accounts[accountId] = acct;
    }
    return acct;
  }

  availableBalance(accountId) {
    const acct = Object.hasOwn(this.accounts, accountId)
      ? this.accounts[accountId]
      : undefined;
    return acct ? acct.balance : 0;
  }

  credit(accountId, amount) {
    const acct = this._account(accountId);
    acct.balance += amount;
  }

  debit(accountId, amount) {
    const acct = this._account(accountId);
    acct.balance -= amount;
  }

  reserve(accountId, amount) {
    const acct = this._account(accountId);
    acct.balance -= amount;
  }

  release(accountId, amount) {
    const acct = this._account(accountId);
    acct.balance += amount;
  }

  // ------------------------------------------------------------------
  // Rule evaluation
  // ------------------------------------------------------------------

  _factsReadBy(ruleset) {
    const out = [];
    const seen = new Set();
    for (const rule of ruleset.rules) {
      for (const fact of collectFacts(rule.when)) {
        if (seen.has(fact) || fact.startsWith("event.")) continue;
        seen.add(fact);
        out.push(fact);
      }
    }
    return out;
  }

  computeFacts(event, now) {
    if (!this.ruleset) return {};
    const wanted = this._factsReadBy(this.ruleset);
    if (wanted.length === 0) return {};

    const engine = new FeatureEngine(this.history, this.accounts);
    let balanceBefore = null;
    if (MONEY_OUT_TYPES.has(event.type)) {
      balanceBefore = this.availableBalance(event.account_id);
    }

    const facts = Object.create(null);
    for (const name of wanted) {
      let value;
      if (Object.hasOwn(FEATURES, name)) {
        value = engine.compute(name, event, now);
      } else if (BUILTIN_FACTS.has(name)) {
        value = engine.builtin(
          name,
          event,
          now,
          balanceBefore,
          this.fraud_payees,
          this.beneficiary_adds
        );
      } else {
        value = null;
      }
      facts[name] = value;
    }
    return facts;
  }

  _evaluate(event, now) {
    const ruleset = this.ruleset;
    if (!ruleset) {
      return ["APPROVE", ["NONE"], [], {}];
    }

    const facts = this.computeFacts(event, now);
    const values = this._factValues(event, now, facts);

    const matched = [];
    const reasons = [];
    let bestDecision = null;

    for (const rule of ruleset.rules) {
      if (!evalCondition(rule.when, values)) continue;
      matched.push(rule.id);
      const rsn = rule.then.reason;
      if (rsn && rsn !== "NONE" && !reasons.includes(rsn)) {
        reasons.push(rsn);
      }
      const dec = rule.then.decision;
      if (
        bestDecision === null ||
        DECISION_SEVERITY[dec] > DECISION_SEVERITY[bestDecision]
      ) {
        bestDecision = dec;
      }
      if (rule.stop) break;
    }

    if (bestDecision === null) {
      const def = ruleset.default || { decision: "APPROVE", reason: "NONE" };
      return [def.decision, ["NONE"], [], facts];
    }

    return [bestDecision, reasons.length > 0 ? reasons : ["NONE"], matched, facts];
  }

  _factValues(event, _now, facts) {
    const values = { ..._eventFacts(event), ...facts };
    return values;
  }

  // ------------------------------------------------------------------
  // Decision pipeline
  // ------------------------------------------------------------------

  decide(event) {
    const etype = event.type;
    const now = parseTs(event.ts);

    if (MONEY_IN_TYPES.has(etype)) {
      const accountId = event.account_id;
      const amount = event.amount;
      this.credit(accountId, amount);
      return new Answer(200, {
        decision: "APPROVE",
        reason_codes: ["NONE"],
        matched_rules: [],
        actions: [],
        balance_after: this.availableBalance(accountId),
        explanation: "Money in credited.",
      });
    }

    const accountId = event.account_id;
    const amount = event.amount;

    // Step 2: frozen account
    let acct = Object.hasOwn(this.accounts, accountId)
      ? this.accounts[accountId]
      : undefined;
    if (acct && acct.frozen) {
      return new Answer(200, {
        decision: "DECLINE",
        reason_codes: ["ACCOUNT_FROZEN"],
        matched_rules: [],
        actions: [],
        balance_after: this.availableBalance(accountId),
        explanation: "Account is frozen.",
      });
    }

    // Step 3: funds
    if (this.availableBalance(accountId) < amount) {
      return new Answer(200, {
        decision: "DECLINE",
        reason_codes: ["INSUFFICIENT_FUNDS"],
        matched_rules: [],
        actions: [],
        balance_after: this.availableBalance(accountId),
        explanation: "Insufficient available balance.",
      });
    }

    // Step 4: rule engine
    let [decision, reasons, matched, facts] = this._evaluate(event, now);

    // Step 5: hold capacity
    if (decision === "HOLD") {
      const hour = now.hour;
      const used = this.holds_used_by_hour.get(hour) ?? 0;
      if (used >= this.hold_capacity_per_hour) {
        decision = "APPROVE";
        reasons = ["HOLD_CAPACITY_EXCEEDED"];
      } else {
        this.holds_used_by_hour.set(hour, used + 1);
      }
    }

    // Step 6: freeze
    const actions = [];
    if (decision === "DECLINE") {
      for (const rule of (this.ruleset && this.ruleset.rules) || []) {
        if (matched.includes(rule.id) && rule.then && rule.then.freeze) {
          actions.push({ type: "FREEZE", account_id: accountId });
          acct = this._account(accountId);
          acct.frozen = true;
          break;
        }
      }
    }

    // Step 7: apply money effect
    if (decision === "APPROVE") {
      this.debit(accountId, amount);
      if (etype === "TRANSFER") {
        const cp = event.counterparty || {};
        const cpAccount = cp.account_id;
        if (event.rail === "INTERNAL" && cpAccount) {
          this.credit(cpAccount, amount);
        }
      }
    } else if (decision === "HOLD") {
      this.reserve(accountId, amount);
      this.holds.set(event.seq, {
        seq: event.seq,
        account_id: accountId,
        amount,
        type: etype,
        event,
        hour: now.hour,
        open: true,
      });
    }

    return new Answer(200, {
      decision,
      reason_codes: reasons,
      matched_rules: matched,
      actions,
      balance_after: this.availableBalance(accountId),
      facts,
      explanation: _explain(decision, reasons, matched, facts),
    });
  }

  // ------------------------------------------------------------------
  // Analyst verdicts
  // ------------------------------------------------------------------

  applyVerdict(event) {
    const ref = event.ref_seq;
    const verdict = event.verdict;
    if (
      typeof ref !== "number" ||
      !Number.isInteger(ref) ||
      (verdict !== "FRAUD" && verdict !== "LEGIT")
    ) {
      return;
    }

    if (verdict === "FRAUD") {
      const src = this.seen_events.get(ref);
      if (src && src.type === "TRANSFER") {
        const cp = src.counterparty || {};
        const payee = cp.account_id;
        if (payee) {
          this.fraud_payees[payee] = true;
        }
      }
    }

    const hold = this.holds.get(ref);
    if (!hold || !hold.open) return;
    hold.open = false;
    this.resolved_holds.add(ref);

    const { account_id: accountId, amount } = hold;
    if (verdict === "FRAUD") {
      this.release(accountId, amount);
    } else {
      const src = hold.event;
      if (src.type === "TRANSFER" && src.rail === "INTERNAL") {
        const cp = src.counterparty || {};
        const cpAccount = cp.account_id;
        if (cpAccount) {
          this.credit(cpAccount, amount);
        }
      }
    }
  }
}

function _formatFactValue(v) {
  if (v === true) return "True";
  if (v === false) return "False";
  if (v === null || v === undefined) return "None";
  return String(v);
}

function _explain(decision, reasons, matched, facts) {
  const bits = [];
  if (matched.length > 0) {
    bits.push(`${decision} by ${matched.join(", ")}`);
  } else {
    bits.push(`${decision} by default`);
  }
  if (reasons && !(reasons.length === 1 && reasons[0] === "NONE")) {
    bits.push(`reasons: ${reasons.join(", ")}`);
  }
  const factEntries = Object.entries(facts || {});
  if (factEntries.length > 0) {
    bits.push(
      "facts: " +
        factEntries.map(([k, v]) => `${k}=${_formatFactValue(v)}`).join(", ")
    );
  }
  return bits.join("; ") + ".";
}

// ---------------------------------------------------------------------------
// Condition evaluation
// ---------------------------------------------------------------------------

export function evalCondition(cond, values) {
  if (Object.hasOwn(cond, "all")) {
    return cond.all.every((c) => evalCondition(c, values));
  }
  if (Object.hasOwn(cond, "any")) {
    return cond.any.some((c) => evalCondition(c, values));
  }
  if (Object.hasOwn(cond, "not")) {
    return !evalCondition(cond.not, values);
  }
  return _evalLeaf(cond, values);
}

const _MISSING = Symbol("MISSING");

function _evalLeaf(leaf, values) {
  const { fact, op } = leaf;
  let { value } = leaf;

  if (op === "is_missing") {
    const actual = Object.hasOwn(values, fact) ? values[fact] : _MISSING;
    return actual === _MISSING || actual === null || actual === undefined;
  }

  const actual = Object.hasOwn(values, fact) ? values[fact] : _MISSING;
  if (actual === _MISSING || actual === null || actual === undefined) {
    return false;
  }

  if (op === "gt" || op === "gte" || op === "lt" || op === "lte") {
    if (typeof actual !== "number" || !Number.isFinite(actual)) return false;
    if (typeof value !== "number" || !Number.isFinite(value)) return false;
    if (op === "gt") return actual > value;
    if (op === "gte") return actual >= value;
    if (op === "lt") return actual < value;
    return actual <= value;
  }

  if (op === "eq" || op === "neq") {
    const equal = _sameType(actual, value) ? _deepEqual(actual, value) : false;
    return op === "eq" ? equal : !equal;
  }

  if (op === "in" || op === "not_in") {
    if (!Array.isArray(value)) value = [value];
    const found = value.some((v) => _sameType(actual, v) && _deepEqual(actual, v));
    return op === "in" ? found : !found;
  }

  if (op === "contains_any") {
    if (typeof actual !== "string") return false;
    if (!Array.isArray(value)) value = [value];
    const hay = actual.normalize("NFC").toLowerCase();
    for (const needle of value) {
      if (typeof needle !== "string") continue;
      const nd = needle.normalize("NFC").toLowerCase();
      if (hay.includes(nd)) return true;
    }
    return false;
  }

  return false;
}

function _sameType(a, b) {
  if (typeof a === "boolean" || typeof b === "boolean") {
    return typeof a === "boolean" && typeof b === "boolean";
  }
  if (typeof a === "string" || typeof b === "string") {
    return typeof a === "string" && typeof b === "string";
  }
  if (typeof a === "number" && typeof b === "number") {
    return Number.isFinite(a) && Number.isFinite(b);
  }
  if (a === null || b === null) {
    return a === null && b === null;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b);
  }
  return typeof a === typeof b;
}

function _deepEqual(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!_sameType(a[i], b[i]) || !_deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  if (
    a &&
    b &&
    typeof a === "object" &&
    typeof b === "object" &&
    !Array.isArray(a) &&
    !Array.isArray(b)
  ) {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (const k of ka) {
      if (!(k in b) || !_sameType(a[k], b[k]) || !_deepEqual(a[k], b[k])) {
        return false;
      }
    }
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// event.* fact extraction
// ---------------------------------------------------------------------------

function _eventFacts(event) {
  const out = Object.create(null);
  for (const [name, path] of Object.entries(FLAT_EVENT_FIELDS)) {
    if (Object.hasOwn(event, name)) out[path] = event[name];
  }
  const cust = event.customer;
  if (cust && typeof cust === "object" && !Array.isArray(cust)) {
    for (const [name, path] of Object.entries(CUSTOMER_FIELDS)) {
      if (Object.hasOwn(cust, name)) out[path] = cust[name];
    }
  }
  const cp = event.counterparty;
  if (cp && typeof cp === "object" && !Array.isArray(cp)) {
    for (const [name, path] of Object.entries(COUNTERPARTY_FIELDS)) {
      if (Object.hasOwn(cp, name)) out[path] = cp[name];
    }
  }
  const mer = event.merchant;
  if (mer && typeof mer === "object" && !Array.isArray(mer)) {
    for (const [name, path] of Object.entries(MERCHANT_FIELDS)) {
      if (Object.hasOwn(mer, name)) out[path] = mer[name];
    }
  }
  const ben = event.beneficiary;
  if (ben && typeof ben === "object" && !Array.isArray(ben)) {
    for (const [name, path] of Object.entries(BENEFICIARY_FIELDS)) {
      if (Object.hasOwn(ben, name)) out[path] = ben[name];
    }
  }
  return out;
}
