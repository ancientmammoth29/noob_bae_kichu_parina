import test from "node:test";
import assert from "node:assert/strict";
import {
  Client,
  analystVerdict,
  beneficiaryAdd,
  config,
  customer,
  deviceChange,
  envelope,
  login,
  minutes,
  remittance,
  rule,
  rulesUpdate,
  ruleset,
  salary,
  sessionStart,
  simSwap,
  transfer,
} from "./helpers.js";

const ACK = {
  decision: "ACK",
  reason_codes: ["NONE"],
  matched_rules: [],
  actions: [],
};

// ---------------------------------------------------------------------------
// Non-money events
// ---------------------------------------------------------------------------

test("session start acks", async () => {
  const client = new Client();
  const answer = await client.start();
  assert.equal(answer.status, 200);
  assert.deepEqual(answer.body, ACK);
});

test("all non-money events ack", async () => {
  const client = new Client();
  await client.start();
  const events = [
    login(2),
    simSwap(3),
    deviceChange(4),
    envelope("S-1", 5, "PASSWORD_RESET", null, {
      customer: customer(),
      device_id: "D-1",
      method: "SMS_OTP",
    }),
    beneficiaryAdd(6),
    envelope("S-1", 7, "SESSION_END"),
  ];
  for (const answer of await client.seqs(events)) {
    assert.equal(answer.status, 200);
    assert.deepEqual(answer.body, ACK);
  }
});

// ---------------------------------------------------------------------------
// Money in
// ---------------------------------------------------------------------------

test("money in credits and approves", async () => {
  const client = new Client();
  await client.start();
  const answer = await client.send(salary(2, 25000));
  const body = answer.body;
  assert.equal(body.decision, "APPROVE");
  assert.deepEqual(body.reason_codes, ["NONE"]);
  assert.deepEqual(body.matched_rules, []);
  assert.equal(body.balance_after, 125000);
});

test("money in ignores rules", async () => {
  const client = new Client();
  await client.start({
    cfg: config({
      rules: ruleset(
        rule(
          "R-1",
          "The amount is 1 Taka or more, then decline it as card testing."
        )
      ),
    }),
  });
  const answer = await client.send(salary(2, 25000));
  assert.equal(answer.body.decision, "APPROVE");
  assert.deepEqual(answer.body.matched_rules, []);
});

test("money in to frozen account still credited", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-FRZ",
      "The amount is 100000 Taka or more, then decline it as mule activity " +
        "and freeze the account."
    )
  );
  await client.start({ cfg: config({ rules }) });
  await client.send(salary(2, 200000));
  const frozen = await client.send(transfer(3, 100000));
  assert.equal(frozen.body.decision, "DECLINE");
  assert.deepEqual(frozen.body.actions, [
    { type: "FREEZE", account_id: "A-1" },
  ]);
  const credited = await client.send(remittance(4, 5000));
  assert.equal(credited.body.decision, "APPROVE");
  assert.equal(credited.body.balance_after, 305000);
});

// ---------------------------------------------------------------------------
// Money out
// ---------------------------------------------------------------------------

test("approve debits balance", async () => {
  const client = new Client();
  await client.start();
  const answer = await client.send(transfer(2, 30000));
  assert.equal(answer.body.decision, "APPROVE");
  assert.equal(answer.body.balance_after, 70000);
});

test("insufficient funds", async () => {
  const client = new Client();
  await client.start();
  const answer = await client.send(transfer(2, 150000));
  const body = answer.body;
  assert.equal(body.decision, "DECLINE");
  assert.deepEqual(body.reason_codes, ["INSUFFICIENT_FUNDS"]);
  assert.deepEqual(body.matched_rules, []);
  assert.deepEqual(body.actions, []);
  assert.equal(body.balance_after, 100000);
});

test("frozen account declines money out", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-FRZ",
      "The amount is 100000 Taka or more, then decline it as mule activity " +
        "and freeze the account."
    )
  );
  await client.start({ cfg: config({ rules }) });
  await client.send(transfer(2, 100000));
  const later = await client.send(transfer(3, 1000));
  assert.equal(later.body.decision, "DECLINE");
  assert.deepEqual(later.body.reason_codes, ["ACCOUNT_FROZEN"]);
  assert.deepEqual(later.body.matched_rules, []);
  assert.deepEqual(later.body.actions, []);
});

test("freeze only applies to decline rules", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-HOLD",
      "The amount is 1000 Taka or more, then hold it for the analysts as " +
        "mule activity and freeze the account."
    )
  );
  await client.start({ cfg: config({ rules }) });
  const answer = await client.send(transfer(2, 5000));
  assert.equal(answer.body.decision, "HOLD");
  assert.deepEqual(answer.body.actions, []);
});

// ---------------------------------------------------------------------------
// Internal transfers
// ---------------------------------------------------------------------------

test("internal transfer credits receiver", async () => {
  const client = new Client();
  await client.start();
  const answer = await client.send(
    transfer(2, 20000, { rail: "INTERNAL", cp_account: "A-2" })
  );
  assert.equal(answer.body.decision, "APPROVE");
  assert.equal(answer.body.balance_after, 80000);
  const sess = client.service.store.get("S-1");
  assert.equal(sess.availableBalance("A-2"), 70000);
});

test("internal transfer hold does not credit receiver", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-HOLD",
      "The amount is 1000 Taka or more, then hold it for the analysts as mule activity."
    )
  );
  await client.start({ cfg: config({ rules }) });
  await client.send(transfer(2, 20000, { rail: "INTERNAL", cp_account: "A-2" }));
  const sess = client.service.store.get("S-1");
  assert.equal(sess.availableBalance("A-2"), 50000);
});

test("internal transfer legit verdict credits receiver", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-HOLD",
      "The amount is 1000 Taka or more, then hold it for the analysts as mule activity."
    )
  );
  await client.start({ cfg: config({ rules }) });
  await client.send(transfer(2, 20000, { rail: "INTERNAL", cp_account: "A-2" }));
  await client.send(analystVerdict(3, 2, "LEGIT"));
  const sess = client.service.store.get("S-1");
  assert.equal(sess.availableBalance("A-2"), 70000);
  assert.equal(sess.availableBalance("A-1"), 80000);
});

// ---------------------------------------------------------------------------
// Holds and analyst verdicts
// ---------------------------------------------------------------------------

test("hold reserves balance", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-HOLD",
      "The amount is 1000 Taka or more, then hold it for the analysts as mule activity."
    )
  );
  await client.start({ cfg: config({ rules }) });
  const answer = await client.send(transfer(2, 30000));
  assert.equal(answer.body.decision, "HOLD");
  assert.equal(answer.body.balance_after, 70000);
});

test("fraud verdict releases reserved amount", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-HOLD",
      "The amount is 1000 Taka or more, then hold it for the analysts as mule activity."
    )
  );
  await client.start({ cfg: config({ rules }) });
  await client.send(transfer(2, 30000));
  const verdict = await client.send(analystVerdict(3, 2, "FRAUD"));
  assert.equal(verdict.status, 200);
  assert.deepEqual(verdict.body, ACK);
  const sess = client.service.store.get("S-1");
  assert.equal(sess.availableBalance("A-1"), 100000);
});

test("legit verdict captures reserved amount", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-HOLD",
      "The amount is 1000 Taka or more, then hold it for the analysts as mule activity."
    )
  );
  await client.start({ cfg: config({ rules }) });
  await client.send(transfer(2, 30000));
  await client.send(analystVerdict(3, 2, "LEGIT"));
  const sess = client.service.store.get("S-1");
  assert.equal(sess.availableBalance("A-1"), 70000);
});

test("verdict on non-hold has no money effect", async () => {
  const client = new Client();
  await client.start();
  await client.send(transfer(2, 30000));
  await client.send(analystVerdict(3, 2, "FRAUD"));
  const sess = client.service.store.get("S-1");
  assert.equal(sess.availableBalance("A-1"), 70000);
});

test("fraud verdict marks payee as fraudster", async () => {
  const client = new Client();
  await client.start();
  await client.send(transfer(2, 1000, { cp_account: "X-99" }));
  await client.send(analystVerdict(3, 2, "FRAUD"));
  const sess = client.service.store.get("S-1");
  assert.equal(sess.fraud_payees["X-99"], true);
});

// ---------------------------------------------------------------------------
// Hold capacity
// ---------------------------------------------------------------------------

test("hold capacity exceeded turns hold into approve", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-HOLD",
      "The amount is 1000 Taka or more, then hold it for the analysts as mule activity."
    )
  );
  await client.start({ cfg: config({ rules, hold_capacity_per_hour: 1 }) });
  const first = await client.send(transfer(2, 1000));
  assert.equal(first.body.decision, "HOLD");
  const second = await client.send(transfer(3, 1000));
  assert.equal(second.body.decision, "APPROVE");
  assert.deepEqual(second.body.reason_codes, ["HOLD_CAPACITY_EXCEEDED"]);
  assert.deepEqual(second.body.matched_rules, ["R-HOLD"]);
});

test("hold capacity does not come back after resolution", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-HOLD",
      "The amount is 1000 Taka or more, then hold it for the analysts as mule activity."
    )
  );
  await client.start({ cfg: config({ rules, hold_capacity_per_hour: 1 }) });
  await client.send(transfer(2, 1000));
  await client.send(analystVerdict(3, 2, "FRAUD"));
  const second = await client.send(transfer(4, 1000));
  assert.equal(second.body.decision, "APPROVE");
  assert.deepEqual(second.body.reason_codes, ["HOLD_CAPACITY_EXCEEDED"]);
});

test("hold capacity is per hour", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-HOLD",
      "The amount is 1000 Taka or more, then hold it for the analysts as mule activity."
    )
  );
  await client.start({ cfg: config({ rules, hold_capacity_per_hour: 1 }) });
  const first = await client.send(transfer(2, 1000, { ts: minutes(5) }));
  assert.equal(first.body.decision, "HOLD");
  const sameHour = await client.send(transfer(3, 1000, { ts: minutes(10) }));
  assert.equal(sameHour.body.decision, "APPROVE");
  const nextHour = await client.send(transfer(4, 1000, { ts: minutes(70) }));
  assert.equal(nextHour.body.decision, "HOLD");
});

// ---------------------------------------------------------------------------
// Rule matching combinations
// ---------------------------------------------------------------------------

test("most severe decision wins", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-HOLD",
      "The amount is 1000 Taka or more, then hold it for the analysts as mule activity.",
      10
    ),
    rule(
      "R-DEC",
      "The amount is 2000 Taka or more, then decline it as card testing.",
      20
    )
  );
  await client.start({ cfg: config({ rules }) });
  const answer = await client.send(transfer(2, 5000));
  const body = answer.body;
  assert.equal(body.decision, "DECLINE");
  assert.deepEqual(body.matched_rules, ["R-HOLD", "R-DEC"]);
  assert.deepEqual(body.reason_codes, ["MULE_ACTIVITY", "CARD_TESTING"]);
});

test("stop rule halts evaluation", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-DEC",
      "The amount is 1000 Taka or more, then decline it as card testing and don't check any further rules.",
      10
    ),
    rule(
      "R-LATER",
      "The amount is 1 Taka or more, then hold it for the analysts as mule activity.",
      20
    )
  );
  await client.start({ cfg: config({ rules }) });
  const answer = await client.send(transfer(2, 5000));
  assert.deepEqual(answer.body.matched_rules, ["R-DEC"]);
  assert.equal(answer.body.decision, "DECLINE");
});

test("non-matching stop rule has no effect", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-SKIP",
      "The amount is 900000 Taka or more, then decline it as card testing and don't check any further rules.",
      10
    ),
    rule(
      "R-LATER",
      "The amount is 1 Taka or more, then hold it for the analysts as mule activity.",
      20
    )
  );
  await client.start({ cfg: config({ rules }) });
  const answer = await client.send(transfer(2, 5000));
  assert.deepEqual(answer.body.matched_rules, ["R-LATER"]);
  assert.equal(answer.body.decision, "HOLD");
});

test("default applies when no rule matches", async () => {
  const client = new Client();
  const rules = ruleset(
    rule("R-1", "The amount is 900000 Taka or more, then decline it as card testing.")
  );
  await client.start({ cfg: config({ rules }) });
  const answer = await client.send(transfer(2, 5000));
  assert.equal(answer.body.decision, "APPROVE");
  assert.deepEqual(answer.body.reason_codes, ["NONE"]);
  assert.deepEqual(answer.body.matched_rules, []);
});

test("disabled rule is not compiled or matched", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-OFF",
      "The amount is 1 Taka or more, then decline it as card testing.",
      10,
      false
    )
  );
  await client.start({ cfg: config({ rules }) });
  const answer = await client.send(transfer(2, 5000));
  assert.equal(answer.body.decision, "APPROVE");
  assert.deepEqual(answer.body.matched_rules, []);
});

test("rule priority then id ordering", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-B",
      "The amount is 1000 Taka or more, then hold it for the analysts as mule activity.",
      20
    ),
    rule(
      "R-A",
      "The amount is 1000 Taka or more, then decline it as card testing.",
      10
    ),
    rule(
      "R-C",
      "The amount is 1000 Taka or more, then hold it for the analysts as mule activity.",
      20
    )
  );
  await client.start({ cfg: config({ rules }) });
  const answer = await client.send(transfer(2, 5000));
  assert.deepEqual(answer.body.matched_rules, ["R-A", "R-B", "R-C"]);
});

// ---------------------------------------------------------------------------
// Rules replacement mid-night
// ---------------------------------------------------------------------------

test("rules update replaces ruleset", async () => {
  const client = new Client();
  await client.start({
    cfg: config({
      rules: ruleset(
        rule(
          "R-OLD",
          "The amount is 1000 Taka or more, then decline it as card testing."
        )
      ),
    }),
  });
  const before = await client.send(transfer(2, 5000));
  assert.equal(before.body.decision, "DECLINE");

  await client.send(
    rulesUpdate(
      3,
      ruleset(
        rule(
          "R-NEW",
          "The amount is 1000 Taka or more, then hold it for the analysts as mule activity."
        )
      )
    )
  );
  const after = await client.send(transfer(4, 5000));
  assert.equal(after.body.decision, "HOLD");
  assert.deepEqual(after.body.matched_rules, ["R-NEW"]);
});

test("failed rules update keeps previous ruleset", async () => {
  const client = new Client();
  await client.start({
    cfg: config({
      rules: ruleset(
        rule(
          "R-OLD",
          "The amount is 1000 Taka or more, then decline it as card testing."
        )
      ),
    }),
  });
  const broken = await client.send(
    rulesUpdate(
      3,
      ruleset(
        rule(
          "R-BAD",
          "This text mentions nothing the language can compile."
        )
      )
    )
  );
  assert.equal(broken.status, 422);
  assert.deepEqual(broken.body, { error: "COMPILATION_FAILED" });
  const after = await client.send(transfer(4, 5000));
  assert.equal(after.body.decision, "DECLINE");
  assert.deepEqual(after.body.matched_rules, ["R-OLD"]);
});

test("failed session start ruleset returns 422", async () => {
  const client = new Client();
  const brokenRules = ruleset(
    rule(
      "R-BAD",
      "The customer has a high risk score, then decline it as card testing."
    )
  );
  const started = await client.start({ cfg: config({ rules: brokenRules }) });
  assert.equal(started.status, 422);
  assert.deepEqual(started.body, { error: "COMPILATION_FAILED" });

  const after = await client.send(transfer(2, 5000));
  assert.equal(after.body.decision, "APPROVE");
  assert.deepEqual(after.body.reason_codes, ["NONE"]);
  assert.deepEqual(after.body.matched_rules, []);
});

test("duplicate of failed session start repeats 422", async () => {
  const client = new Client();
  const brokenRules = ruleset(
    rule("R-BAD", "This text mentions nothing the language can compile.")
  );
  const first = await client.start({ cfg: config({ rules: brokenRules }) });
  assert.equal(first.status, 422);
  const duplicate = await client.send(
    sessionStart({ cfg: config({ rules: brokenRules }) })
  );
  assert.equal(duplicate.status, 422);
  assert.deepEqual(duplicate.body, { error: "COMPILATION_FAILED" });
});
