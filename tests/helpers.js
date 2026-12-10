/**
 * Shared helpers for the Night Watch Node.js test suite.
 */

import { NightWatchService } from "../src/service.js";

export const TS0 = "2026-12-10T22:00:00+06:00";

export function minutes(n) {
  const baseMs = Date.parse(TS0);
  const dhakaMs = baseMs + n * 60000 + 6 * 3600000;
  const d = new Date(dhakaMs);
  const pad = (x) => String(x).padStart(2, "0");
  return (
    `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}+06:00`
  );
}

export const CUSTOMER = {
  id: "C-1",
  segment: "SALARIED",
  age_band: "26-35",
  account_age_days: 900,
  last_active_days: 2,
  avg_monthly_out: 40000,
  home_geo: "Dhaka",
};

export function customer(overrides = {}) {
  return { ...CUSTOMER, ...overrides };
}

export function ruleset(...rules) {
  let defaultDecision = "APPROVE";
  let defaultReason = "NONE";
  let version = "R-1";
  const actualRules = [];
  for (const r of rules) {
    if (r && r.__rulesetOpts) {
      defaultDecision = r.defaultDecision ?? defaultDecision;
      defaultReason = r.defaultReason ?? defaultReason;
      version = r.version ?? version;
    } else {
      actualRules.push(r);
    }
  }
  return {
    version,
    default: { decision: defaultDecision, reason: defaultReason },
    rules: actualRules,
  };
}

export function rule(rid, text, priority = 10, enabled = true) {
  return { id: rid, priority, enabled, text };
}

export function config({
  accounts = null,
  rules = null,
  hold_capacity_per_hour = 5,
  gap_timeout_ms = 1500,
} = {}) {
  return {
    night_start: TS0,
    night_end: "2026-12-11T04:00:00+06:00",
    hold_capacity_per_hour,
    gap_timeout_ms,
    accounts: accounts ?? [
      { account_id: "A-1", customer_id: "C-1", balance: 100000 },
      { account_id: "A-2", customer_id: "C-2", balance: 50000 },
    ],
    rules: rules ?? ruleset(),
  };
}

export function sessionStart({
  session_id = "S-1",
  seq = 1,
  cfg = null,
} = {}) {
  return {
    session_id,
    seq,
    type: "SESSION_START",
    ts: TS0,
    received_at: TS0,
    config: cfg ?? config(),
  };
}

export function envelope(sessionId, seq, etype, ts = null, fields = {}) {
  return {
    session_id: sessionId,
    seq,
    type: etype,
    ts: ts || minutes(seq),
    received_at: minutes(seq),
    ...fields,
  };
}

export function transfer(
  seq,
  amount,
  {
    account_id = "A-1",
    rail = "NPSB",
    cp_account = "X-1",
    first_seen = null,
    ts = null,
    session_id = "S-1",
    device = "D-1",
    geo = "Dhaka",
    memo = null,
    cust = null,
  } = {}
) {
  const ev = envelope(session_id, seq, "TRANSFER", ts, {
    customer: cust || customer(),
    account_id,
    amount,
    rail,
    device_id: device,
    geo,
    counterparty: {
      account_id: cp_account,
      bank: "Eastern Bank",
      name: "Payee",
      first_seen,
    },
  });
  if (memo !== null) ev.memo = memo;
  return ev;
}

export function mfsCashout(
  seq,
  amount,
  {
    account_id = "A-1",
    agent_id = "AG-1",
    ts = null,
    session_id = "S-1",
    cust = null,
  } = {}
) {
  return envelope(session_id, seq, "MFS_CASHOUT", ts, {
    customer: cust || customer(),
    account_id,
    amount,
    agent_id,
    geo: "Dhaka",
  });
}

export function cardTxn(
  seq,
  amount,
  {
    card_id = "CARD-1",
    account_id = "A-1",
    ts = null,
    session_id = "S-1",
    category = "grocery",
    cust = null,
  } = {}
) {
  return envelope(session_id, seq, "CARD_TXN", ts, {
    customer: cust || customer(),
    account_id,
    amount,
    card_id,
    merchant: { id: "M-1", category, country: "BD" },
    entry_mode: "POS",
  });
}

export function billPay(
  seq,
  amount,
  {
    account_id = "A-1",
    ts = null,
    session_id = "S-1",
    cust = null,
  } = {}
) {
  return envelope(session_id, seq, "BILL_PAY", ts, {
    customer: cust || customer(),
    account_id,
    amount,
    biller_category: "utility",
  });
}

export function login(
  seq,
  {
    success = true,
    device = "D-1",
    ts = null,
    session_id = "S-1",
    cust = null,
  } = {}
) {
  return envelope(session_id, seq, "LOGIN", ts, {
    customer: cust || customer(),
    device_id: device,
    geo: "Dhaka",
    success,
  });
}

export function simSwap(
  seq,
  { ts = null, session_id = "S-1", cust = null } = {}
) {
  return envelope(session_id, seq, "SIM_SWAP", ts, {
    customer: cust || customer(),
  });
}

export function passwordReset(
  seq,
  { method = "SMS_OTP", ts = null, session_id = "S-1", cust = null } = {}
) {
  return envelope(session_id, seq, "PASSWORD_RESET", ts, {
    customer: cust || customer(),
    device_id: "D-1",
    method,
  });
}

export function deviceChange(
  seq,
  {
    old_device = "D-1",
    new_device = "D-2",
    ts = null,
    session_id = "S-1",
    cust = null,
  } = {}
) {
  return envelope(session_id, seq, "DEVICE_CHANGE", ts, {
    customer: cust || customer(),
    old_device_id: old_device,
    new_device_id: new_device,
  });
}

export function beneficiaryAdd(
  seq,
  { account = "X-1", ts = null, session_id = "S-1", cust = null } = {}
) {
  return envelope(session_id, seq, "BENEFICIARY_ADD", ts, {
    customer: cust || customer(),
    beneficiary: { account_id: account, bank: "Eastern Bank", name: "P" },
  });
}

export function salary(
  seq,
  amount,
  { account_id = "A-1", ts = null, session_id = "S-1", cust = null } = {}
) {
  return envelope(session_id, seq, "SALARY_CREDIT", ts, {
    customer: cust || customer(),
    account_id,
    amount,
    source: "ACME LTD",
  });
}

export function remittance(
  seq,
  amount,
  { account_id = "A-1", ts = null, session_id = "S-1", cust = null } = {}
) {
  return envelope(session_id, seq, "REMITTANCE_IN", ts, {
    customer: cust || customer(),
    account_id,
    amount,
    source_country: "UAE",
  });
}

export function analystVerdict(
  seq,
  refSeq,
  verdict = "FRAUD",
  { ts = null, session_id = "S-1" } = {}
) {
  return envelope(session_id, seq, "ANALYST_VERDICT", ts, {
    ref_seq: refSeq,
    verdict,
  });
}

export function rulesUpdate(
  seq,
  rules,
  { ts = null, session_id = "S-1" } = {}
) {
  return envelope(session_id, seq, "RULES_UPDATE", ts, { rules });
}

export class Client {
  constructor() {
    this.service = new NightWatchService();
  }

  async send(event) {
    let body;
    if (
      event instanceof Uint8Array ||
      event instanceof ArrayBuffer ||
      typeof event === "string"
    ) {
      body = event;
    } else {
      body = JSON.stringify(event);
    }
    const answer = await this.service.handle(body);
    return { status: answer.status, body: answer.body };
  }

  async start(opts = {}) {
    return this.send(sessionStart(opts));
  }

  async seqs(events) {
    const out = [];
    for (const e of events) {
      out.push(await this.send(e));
    }
    return out;
  }
}
