/**
 * Feature and built-in fact computation.
 *
 * Given the ordered history of a night and the event currently under evaluation,
 * produce the value of every feature / built-in fact that the rule engine reads.
 */

import { FEATURES, MONEY_OUT_TYPES } from "./keywords.js";
import { parseIsoTimestamp } from "./validation.js";

export function parseTs(value) {
  const parsed = parseIsoTimestamp(value);
  if (!parsed) {
    throw new Error(`Invalid timestamp: ${value}`);
  }
  return parsed;
}

export class FeatureEngine {
  constructor(history, accounts) {
    this.history = history;
    this.accounts = accounts;
  }

  _customerId(event) {
    const cust = event.customer;
    if (cust && typeof cust === "object" && !Array.isArray(cust)) {
      return cust.id ?? null;
    }
    return null;
  }

  _accountId(event) {
    return event.account_id ?? null;
  }

  _deviceId(event) {
    return event.device_id ?? null;
  }

  _cardId(event) {
    return event.card_id ?? null;
  }

  _payeeId(event) {
    const cp = event.counterparty;
    if (cp && typeof cp === "object" && !Array.isArray(cp)) {
      return cp.account_id ?? null;
    }
    return null;
  }

  _keyValue(event, key) {
    if (key === "account") return this._accountId(event);
    if (key === "customer") return this._customerId(event);
    if (key === "card") return this._cardId(event);
    if (key === "device") return this._deviceId(event);
    if (key === "payee") return this._payeeId(event);
    return null;
  }

  _valueOf(event, field) {
    if (field === "account_id") return event.account_id ?? null;
    if (field === "customer_id") return this._customerId(event);
    if (field === "device_id") return event.device_id ?? null;
    if (field === "card_id") return event.card_id ?? null;
    if (field === "agent_id") return event.agent_id ?? null;
    if (field === "memo") return event.memo ?? null;
    if (field === "method") return event.method ?? null;
    if (field === "new_device_id") return event.new_device_id ?? null;
    return null;
  }

  compute(name, current, now) {
    const spec = FEATURES[name];
    if (!spec) return null;

    const { kind, key, types, window } = spec;
    const cur = Boolean(spec.cur);
    const valueField = spec.value_field ?? null;
    const amountMin = spec.amount_min ?? null;
    const amountMax = spec.amount_max ?? null;
    const successFlag = spec.success ?? null;

    const curKey = this._keyValue(current, key);
    if (curKey === null || curKey === undefined) return null;

    const matchesTypes = (event) => {
      const et = event.type;
      if (types.includes("OUT") && MONEY_OUT_TYPES.has(et)) return true;
      return types.includes(et);
    };

    const matchesSuccess = (event) => {
      if (successFlag === null) return true;
      return Boolean(event.success) === Boolean(successFlag);
    };

    const matchesAmount = (event) => {
      const amt = event.amount;
      const isInt = typeof amt === "number" && Number.isInteger(amt);
      if (amountMin !== null && (!isInt || amt < amountMin)) return false;
      if (amountMax !== null && (!isInt || amt > amountMax)) return false;
      return true;
    };

    const matchesNewCp = (event) => {
      const cp = event.counterparty;
      if (!cp || typeof cp !== "object" || Array.isArray(cp)) return false;
      return (cp.first_seen ?? null) === null;
    };

    const extraOk = (event) => {
      if (spec.require_new_counterparty && !matchesNewCp(event)) return false;
      return true;
    };

    const candidates = [];
    const minWindowMs = window !== null ? now.epochMs - window * 60000 : null;

    for (const entry of this.history) {
      const ev = entry.event;
      if (!matchesTypes(ev)) continue;
      if (!matchesSuccess(ev)) continue;
      if ((amountMin !== null || amountMax !== null) && !matchesAmount(ev)) {
        continue;
      }
      if (!extraOk(ev)) continue;
      if (this._keyValue(ev, key) !== curKey) continue;
      if (minWindowMs !== null) {
        const pastTs = parseTs(ev.ts);
        if (pastTs.epochMs < minWindowMs || pastTs.epochMs > now.epochMs) {
          continue;
        }
      }
      candidates.push(ev);
    }

    if (cur) {
      if (
        matchesTypes(current) &&
        matchesSuccess(current) &&
        ((amountMin === null && amountMax === null) || matchesAmount(current)) &&
        extraOk(current)
      ) {
        candidates.push(current);
      }
    }

    if (kind === "count") return candidates.length;

    if (kind === "distinct") {
      const vals = new Set();
      for (const ev of candidates) {
        const v = this._valueOf(ev, valueField);
        if (v === null || v === undefined) continue;
        if (
          typeof v === "string" ||
          typeof v === "number" ||
          typeof v === "boolean"
        ) {
          vals.add(v);
        } else {
          vals.add(JSON.stringify(v));
        }
      }
      return vals.size;
    }

    if (kind === "sum") {
      let total = 0;
      for (const ev of candidates) {
        const amt = ev.amount;
        if (typeof amt !== "number" || !Number.isInteger(amt)) continue;
        total += amt;
      }
      return total;
    }

    if (kind === "max") {
      let best = null;
      for (const ev of candidates) {
        const amt = ev.amount;
        if (typeof amt !== "number" || !Number.isInteger(amt)) continue;
        if (best === null || amt > best) best = amt;
      }
      return best;
    }

    if (kind === "latest") {
      let bestEv = null;
      let bestMs = null;
      for (const ev of candidates) {
        const t = parseTs(ev.ts).epochMs;
        if (bestMs === null || t >= bestMs) {
          bestMs = t;
          bestEv = ev;
        }
      }
      if (bestEv === null) return null;
      return this._valueOf(bestEv, valueField);
    }

    if (kind === "mins_since") {
      let bestMs = null;
      for (const ev of candidates) {
        const t = parseTs(ev.ts).epochMs;
        if (bestMs === null || t > bestMs) bestMs = t;
      }
      if (bestMs === null) return null;
      return Math.floor((now.epochMs - bestMs) / 60000);
    }

    return null;
  }

  builtin(name, current, now, balanceBefore, fraudPayees, beneficiaryAdds) {
    const etype = current.type;

    if (name === "account.balance") {
      if (!MONEY_OUT_TYPES.has(etype)) return null;
      return balanceBefore;
    }

    if (name === "txn.hour") {
      if (!MONEY_OUT_TYPES.has(etype)) return null;
      return now.hour;
    }

    if (name === "txn.geo_is_home") {
      if (!MONEY_OUT_TYPES.has(etype)) return null;
      const geo = current.geo;
      if (geo === null || geo === undefined) return null;
      const cust = current.customer || {};
      const home = cust.home_geo;
      if (home === null || home === undefined) return null;
      return geo === home;
    }

    if (name === "txn.amount_pct_of_monthly_avg") {
      if (!MONEY_OUT_TYPES.has(etype)) return null;
      const amount = current.amount;
      if (typeof amount !== "number" || !Number.isInteger(amount)) return null;
      const cust = current.customer || {};
      const avg = cust.avg_monthly_out;
      if (typeof avg !== "number" || !Number.isInteger(avg)) return null;
      const denom = Math.max(1, avg);
      return Math.floor((amount * 100) / denom);
    }

    if (etype !== "TRANSFER") return null;

    const cp = current.counterparty || {};

    if (name === "counterparty.is_new") {
      if (!Object.hasOwn(cp, "first_seen")) return null;
      return (cp.first_seen ?? null) === null;
    }

    if (name === "counterparty.first_seen_days") {
      const firstSeen = cp.first_seen;
      if (firstSeen === null || firstSeen === undefined) return null;
      const fs = parseIsoTimestamp(firstSeen);
      if (!fs) return null;
      return now.dayNumber - fs.dayNumber;
    }

    if (name === "counterparty.confirmed_fraud") {
      const payee = cp.account_id;
      if (payee === null || payee === undefined) return null;
      return Boolean(Object.hasOwn(fraudPayees, payee) && fraudPayees[payee]);
    }

    if (name === "counterparty.mins_since_beneficiary_add") {
      const payee = cp.account_id;
      if (payee === null || payee === undefined) return null;
      const custId = this._customerId(current);
      let bestMs = null;
      for (const add of beneficiaryAdds) {
        const ben = add.beneficiary || {};
        if (ben.account_id !== payee) continue;
        if (custId !== null && this._customerId(add) !== custId) continue;
        const t = parseTs(add.ts).epochMs;
        if (bestMs === null || t > bestMs) bestMs = t;
      }
      if (bestMs === null) return null;
      return Math.floor((now.epochMs - bestMs) / 60000);
    }

    return null;
  }
}
