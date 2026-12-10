import test from "node:test";
import assert from "node:assert/strict";
import {
  Client,
  beneficiaryAdd,
  billPay,
  cardTxn,
  config,
  customer,
  login,
  mfsCashout,
  minutes,
  passwordReset,
  rule,
  ruleset,
  simSwap,
  transfer,
} from "./helpers.js";

// ---------------------------------------------------------------------------
// Counts
// ---------------------------------------------------------------------------

test("out count window", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-1",
      "The number of outgoing payments (transfers, MFS cash-outs, card " +
        "payments or bill payments) from the same account in the 10 minutes " +
        "before this one is 2 or more, then decline it as card testing."
    )
  );
  await client.start({ cfg: config({ rules }) });
  await client.send(billPay(2, 1000, { ts: minutes(2) }));
  await client.send(cardTxn(3, 1000, { ts: minutes(3) }));
  const answer = await client.send(transfer(4, 1000, { ts: minutes(4) }));
  assert.equal(answer.body.decision, "DECLINE");
  assert.equal(answer.body.facts["f.out_count_10m"], 2);
});

test("out count window excludes older events", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-1",
      "The number of outgoing payments (transfers, MFS cash-outs, card " +
        "payments or bill payments) from the same account in the 10 minutes " +
        "before this one is 2 or more, then decline it as card testing."
    )
  );
  await client.start({ cfg: config({ rules }) });
  await client.send(billPay(2, 1000, { ts: minutes(1) }));
  await client.send(cardTxn(3, 1000, { ts: minutes(2) }));
  const answer = await client.send(transfer(4, 1000, { ts: minutes(40) }));
  assert.equal(answer.body.decision, "APPROVE");
  assert.equal(answer.body.facts["f.out_count_10m"], 0);
});

test("out count is per account", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-1",
      "The number of outgoing payments (transfers, MFS cash-outs, card " +
        "payments or bill payments) from the same account in the 10 minutes " +
        "before this one is 1 or more, then decline it as card testing."
    )
  );
  await client.start({ cfg: config({ rules }) });
  await client.send(cardTxn(2, 1000, { account_id: "A-2", ts: minutes(2) }));
  const answer = await client.send(
    transfer(3, 1000, { account_id: "A-1", ts: minutes(3) })
  );
  assert.equal(answer.body.facts["f.out_count_10m"], 0);
});

test("card count is per card", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-1",
      "The number of card transactions on the same card in the 10 minutes " +
        "before this one is 1 or more, then decline it as card testing."
    )
  );
  await client.start({ cfg: config({ rules }) });
  await client.send(cardTxn(2, 100, { card_id: "CARD-1", ts: minutes(2) }));
  const answer = await client.send(
    cardTxn(3, 100, { card_id: "CARD-2", ts: minutes(3) })
  );
  assert.equal(answer.body.facts["f.card_count_10m"], 0);
});

test("small card count", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-1",
      "The number of card transactions of 100 Taka or less on the same card " +
        "in the 10 minutes before this one is 2 or more, then decline it as " +
        "card testing."
    )
  );
  await client.start({ cfg: config({ rules }) });
  await client.send(cardTxn(2, 50, { ts: minutes(2) }));
  await client.send(cardTxn(3, 100, { ts: minutes(3) }));
  const answer = await client.send(cardTxn(4, 20, { ts: minutes(4) }));
  assert.equal(answer.body.facts["f.small_card_10m"], 2);
});

test("failed logins count", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-1",
      "The customer has failed to log in 2 or more times in the 45 minutes " +
        "before this event, then hold it for the analysts as an account " +
        "takeover."
    )
  );
  await client.start({ cfg: config({ rules }) });
  await client.send(login(2, { success: false, ts: minutes(2) }));
  await client.send(login(3, { success: false, ts: minutes(3) }));
  const answer = await client.send(transfer(4, 1000, { ts: minutes(4) }));
  assert.equal(answer.body.decision, "HOLD");
  assert.equal(answer.body.facts["f.failed_logins_45m"], 2);
});

test("failed logins only counts failures", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-1",
      "The customer has failed to log in 1 or more times in the 45 minutes " +
        "before this event, then hold it for the analysts as an account " +
        "takeover."
    )
  );
  await client.start({ cfg: config({ rules }) });
  await client.send(login(2, { success: true, ts: minutes(2) }));
  const answer = await client.send(transfer(3, 1000, { ts: minutes(3) }));
  assert.equal(answer.body.decision, "APPROVE");
  assert.equal(answer.body.facts["f.failed_logins_45m"], 0);
});

// ---------------------------------------------------------------------------
// Sums and maxima
// ---------------------------------------------------------------------------

test("out sum window", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-1",
      "The total amount of outgoing payments (transfers, MFS cash-outs, " +
        "card payments or bill payments) from the same account in the 30 " +
        "minutes before this one is 12000 Taka or more, then hold it for the " +
        "analysts as mule activity."
    )
  );
  await client.start({ cfg: config({ rules }) });
  await client.send(billPay(2, 5000, { ts: minutes(2) }));
  await client.send(cardTxn(3, 8000, { ts: minutes(3) }));
  const answer = await client.send(transfer(4, 1000, { ts: minutes(4) }));
  assert.equal(answer.body.decision, "HOLD");
  assert.equal(answer.body.facts["f.out_sum_30m"], 13000);
});

test("card max is missing when empty", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-1",
      "The largest card payment on the same card in the 30 minutes before " +
        "this one is 5000 Taka or more, then decline it as card testing."
    )
  );
  await client.start({ cfg: config({ rules }) });
  const answer = await client.send(cardTxn(2, 100, { ts: minutes(2) }));
  assert.equal(answer.body.facts["f.card_max_30m"], null);
});

test("card max includes current event", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-1",
      "The largest card payment on the same card in the 120 minutes before " +
        "this one is 5000 Taka or more, then decline it as card testing."
    )
  );
  await client.start({ cfg: config({ rules }) });
  const answer = await client.send(cardTxn(2, 9000, { ts: minutes(2) }));
  assert.equal(answer.body.decision, "DECLINE");
  assert.equal(answer.body.facts["f.card_max_120m"], 9000);
});

// ---------------------------------------------------------------------------
// Distinct counts / fan-in
// ---------------------------------------------------------------------------

test("distinct agents", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-1",
      "The number of distinct agents used for MFS cash-outs from the same " +
        "account in the 90 minutes before this one is 2 or more, then hold it " +
        "for the analysts as mule activity."
    )
  );
  await client.start({ cfg: config({ rules }) });
  await client.send(mfsCashout(2, 500, { agent_id: "AG-1", ts: minutes(2) }));
  await client.send(mfsCashout(3, 500, { agent_id: "AG-2", ts: minutes(3) }));
  const answer = await client.send(
    mfsCashout(4, 500, { agent_id: "AG-3", ts: minutes(4) })
  );
  assert.equal(answer.body.decision, "HOLD");
  assert.equal(answer.body.facts["f.agents_90m"], 3);
});

test("distinct senders to payee", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-1",
      "The number of distinct senders that have sent money to the same payee " +
        "in the 30 minutes before this one is 2 or more, then hold it for the " +
        "analysts as mule activity."
    )
  );
  await client.start({ cfg: config({ rules }) });
  await client.send(transfer(2, 500, { cp_account: "X-7", ts: minutes(2) }));
  await client.send(
    transfer(3, 500, {
      cp_account: "X-7",
      account_id: "A-2",
      cust: customer({ id: "C-2" }),
      ts: minutes(3),
    })
  );
  const answer = await client.send(
    transfer(4, 500, { cp_account: "X-7", ts: minutes(4) })
  );
  assert.equal(answer.body.facts["f.cp_senders_30m"], 2);
});

// ---------------------------------------------------------------------------
// Minutes since
// ---------------------------------------------------------------------------

test("mins since sim swap", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-1",
      "The minutes since the customer's latest SIM swap is 60 or less, then " +
        "hold it for the analysts as an account takeover."
    )
  );
  await client.start({ cfg: config({ rules }) });
  await client.send(simSwap(2, { ts: minutes(2) }));
  const answer = await client.send(transfer(3, 1000, { ts: minutes(17) }));
  assert.equal(answer.body.facts["f.mins_since_sim_swap"], 15);
});

test("mins since login only counts success", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-1",
      "The minutes since the customer's latest successful login is 30 or " +
        "less, then hold it for the analysts as an account takeover."
    )
  );
  await client.start({ cfg: config({ rules }) });
  await client.send(login(2, { success: true, ts: minutes(2) }));
  await client.send(login(3, { success: false, ts: minutes(3) }));
  const answer = await client.send(transfer(4, 1000, { ts: minutes(4) }));
  assert.equal(answer.body.facts["f.mins_since_login"], 2);
});

test("mins since reset", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-1",
      "The minutes since the customer's latest password reset is 30 or less, " +
        "then hold it for the analysts as an account takeover."
    )
  );
  await client.start({ cfg: config({ rules }) });
  await client.send(passwordReset(2, { ts: minutes(2) }));
  const answer = await client.send(transfer(3, 1000, { ts: minutes(10) }));
  assert.equal(answer.body.facts["f.mins_since_reset"], 8);
});

test("last reset method", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-1",
      'The method of the latest password reset is "CALL_CENTER", then hold ' +
        "it for the analysts as a social engineering scam."
    )
  );
  await client.start({ cfg: config({ rules }) });
  await client.send(
    passwordReset(2, { method: "CALL_CENTER", ts: minutes(2) })
  );
  const answer = await client.send(transfer(3, 1000, { ts: minutes(3) }));
  assert.equal(answer.body.facts["f.last_reset_method"], "CALL_CENTER");
  assert.equal(answer.body.decision, "HOLD");
});

// ---------------------------------------------------------------------------
// Memos
// ---------------------------------------------------------------------------

test("last memo", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-1",
      'The memo of the latest transfer from the same account is "gift", ' +
        "then hold it for the analysts as a social engineering scam."
    )
  );
  await client.start({ cfg: config({ rules }) });
  await client.send(transfer(2, 1000, { memo: "gift", ts: minutes(2) }));
  const answer = await client.send(transfer(3, 1000, { ts: minutes(3) }));
  assert.equal(answer.body.facts["f.last_memo"], "gift");
});

test("last memo is missing when no memo", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-1",
      'The memo of the latest transfer from the same account is "gift", ' +
        "then hold it for the analysts as a social engineering scam."
    )
  );
  await client.start({ cfg: config({ rules }) });
  await client.send(transfer(2, 1000, { ts: minutes(2) }));
  const answer = await client.send(transfer(3, 1000, { ts: minutes(3) }));
  assert.equal(answer.body.facts["f.last_memo"], null);
});

test("contains any is case insensitive", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-1",
      "The memo of the latest transfer from the same account contains any of " +
        'these, ignoring case: "INVEST", "BONUS", then hold it for the ' +
        "analysts as a social engineering scam."
    )
  );
  await client.start({ cfg: config({ rules }) });
  await client.send(transfer(2, 1000, { memo: "invest bonus", ts: minutes(2) }));
  const answer = await client.send(transfer(3, 1000, { ts: minutes(3) }));
  assert.equal(answer.body.decision, "HOLD");
});

// ---------------------------------------------------------------------------
// Built-in facts
// ---------------------------------------------------------------------------

test("builtin account balance", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-1",
      "The available balance of the account is 50000 Taka or less, then hold " +
        "it for the analysts as mule activity."
    )
  );
  await client.start({ cfg: config({ rules }) });
  const answer = await client.send(transfer(2, 1000));
  assert.equal(answer.body.facts["account.balance"], 100000);
});

test("builtin txn hour", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-1",
      "The hour of the day of the event is 22, then hold it for the analysts " +
        "as mule activity."
    )
  );
  await client.start({ cfg: config({ rules }) });
  const answer = await client.send(transfer(2, 1000));
  assert.equal(answer.body.facts["txn.hour"], 22);
});

test("builtin geo is home", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-1",
      "The event's geo is the customer's home geo, then hold it for the " +
        "analysts as mule activity."
    )
  );
  await client.start({ cfg: config({ rules }) });
  const same = await client.send(transfer(2, 1000, { geo: "Dhaka" }));
  assert.equal(same.body.facts["txn.geo_is_home"], true);
  const other = await client.send(transfer(3, 1000, { geo: "Chattogram" }));
  assert.equal(other.body.facts["txn.geo_is_home"], false);
});

test("builtin amount pct of monthly avg", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-1",
      "The amount as a percentage of the customer's average monthly " +
        "outgoing is 100 or more, then hold it for the analysts as mule " +
        "activity."
    )
  );
  await client.start({ cfg: config({ rules }) });
  const answer = await client.send(transfer(2, 40000));
  assert.equal(answer.body.facts["txn.amount_pct_of_monthly_avg"], 100);
});

test("builtin counterparty is new", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-1",
      "The transfer is to a payee this customer has never paid before, then " +
        "hold it for the analysts as an account takeover."
    )
  );
  await client.start({ cfg: config({ rules }) });
  const isNew = await client.send(transfer(2, 1000, { first_seen: null }));
  assert.equal(isNew.body.facts["counterparty.is_new"], true);
  const known = await client.send(
    transfer(3, 1000, { first_seen: "2026-11-01" })
  );
  assert.equal(known.body.facts["counterparty.is_new"], false);
});

test("builtin counterparty first_seen_days", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-1",
      "The number of days since the customer first paid this payee is 30 or " +
        "less, then hold it for the analysts as an account takeover."
    )
  );
  await client.start({ cfg: config({ rules }) });
  const answer = await client.send(
    transfer(2, 1000, { first_seen: "2026-11-25" })
  );
  assert.equal(answer.body.facts["counterparty.first_seen_days"], 15);
});

test("builtin confirmed fraud", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-1",
      "The payee is a confirmed fraudster, then decline it as mule activity."
    )
  );
  await client.start({ cfg: config({ rules }) });
  await client.send(transfer(2, 1000, { cp_account: "X-5" }));
  await client.send({
    session_id: "S-1",
    seq: 3,
    type: "ANALYST_VERDICT",
    ts: minutes(3),
    received_at: minutes(3),
    ref_seq: 2,
    verdict: "FRAUD",
  });
  const answer = await client.send(transfer(4, 1000, { cp_account: "X-5" }));
  assert.equal(answer.body.facts["counterparty.confirmed_fraud"], true);
  assert.equal(answer.body.decision, "DECLINE");
});

test("builtin mins since beneficiary add", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-1",
      "The number of minutes since the customer last added this payee as a " +
        "beneficiary is 30 or less, then hold it for the analysts as a social " +
        "engineering scam."
    )
  );
  await client.start({ cfg: config({ rules }) });
  await client.send(beneficiaryAdd(2, { account: "X-3", ts: minutes(2) }));
  const answer = await client.send(
    transfer(3, 1000, { cp_account: "X-3", ts: minutes(12) })
  );
  assert.equal(
    answer.body.facts["counterparty.mins_since_beneficiary_add"],
    10
  );
});

// ---------------------------------------------------------------------------
// Facts dict shape
// ---------------------------------------------------------------------------

test("facts exclude event fields", async () => {
  const client = new Client();
  const rules = ruleset(
    rule("R-1", "The amount is 1000 Taka or more, then decline it as card testing.")
  );
  await client.start({ cfg: config({ rules }) });
  const answer = await client.send(transfer(2, 5000));
  assert.deepEqual(answer.body.facts, {});
});

test("facts only contain facts read by enabled rules", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-1",
      "The minutes since the customer's latest SIM swap is 60 or less, then hold it for the analysts as an account takeover."
    ),
    rule(
      "R-2",
      "The number of outgoing payments (transfers, MFS cash-outs, card payments or bill payments) from the same account in the 10 minutes before this one is 1 or more, then decline it as card testing.",
      20
    )
  );
  await client.start({ cfg: config({ rules }) });
  const answer = await client.send(transfer(2, 1000));
  const facts = answer.body.facts;
  assert.ok("f.mins_since_sim_swap" in facts);
  assert.ok("f.out_count_10m" in facts);
  assert.ok(!("event.amount" in facts));
});

test("facts appear in evaluation order", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-1",
      "The number of outgoing payments (transfers, MFS cash-outs, card payments or bill payments) from the same account in the 10 minutes before this one is 1 or more, then decline it as card testing."
    ),
    rule(
      "R-2",
      "The minutes since the customer's latest SIM swap is 60 or less, then hold it for the analysts as an account takeover.",
      20
    )
  );
  await client.start({ cfg: config({ rules }) });
  const answer = await client.send(transfer(2, 1000));
  const keys = Object.keys(answer.body.facts);
  assert.ok(
    keys.indexOf("f.out_count_10m") < keys.indexOf("f.mins_since_sim_swap")
  );
});

test("disabled rule facts are not reported", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-ON",
      "The minutes since the customer's latest SIM swap is 60 or less, then hold it for the analysts as an account takeover."
    ),
    rule(
      "R-OFF",
      "The number of outgoing payments (transfers, MFS cash-outs, card payments or bill payments) from the same account in the 10 minutes before this one is 1 or more, then decline it as card testing.",
      20,
      false
    )
  );
  await client.start({ cfg: config({ rules }) });
  const answer = await client.send(transfer(2, 1000));
  const facts = answer.body.facts;
  assert.ok("f.mins_since_sim_swap" in facts);
  assert.ok(!("f.out_count_10m" in facts));
});
