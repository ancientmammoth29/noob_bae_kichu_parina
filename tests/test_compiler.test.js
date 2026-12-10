import test from "node:test";
import assert from "node:assert/strict";
import { CompilationError, compileRuleset } from "../src/compiler.js";

const ATO_02_TEXT =
  "If the customer's SIM was swapped 60 minutes ago or less, and it's a " +
  "transfer to a payee they have never paid before, and on top of both of " +
  "those either the amount is 50000 Taka or more or the account has already " +
  "sent 1 or more outgoing payments (transfers, MFS cash-outs, card payments " +
  "or bill payments) in the 10 minutes before this one, then decline it as " +
  "an account takeover, freeze the account, and don't check any further rules.";

const ATO_03_TEXT =
  "If the customer failed to log in 2 or more times in the 45 minutes before " +
  "this event, and their SIM was swapped 60 minutes ago or less, hold it for " +
  "the analysts as an account takeover, and keep checking the rest";

const ATO_02_EXPECTED_WHEN = {
  all: [
    { fact: "f.mins_since_sim_swap", op: "lte", value: 60 },
    { fact: "counterparty.is_new", op: "eq", value: true },
    {
      any: [
        { fact: "event.amount", op: "gte", value: 50000 },
        { fact: "f.out_count_10m", op: "gte", value: 1 },
      ],
    },
  ],
};

function compileOne(ruleId, text, priority = 10) {
  const rs = {
    version: "v",
    default: { decision: "APPROVE", reason: "NONE" },
    rules: [{ id: ruleId, priority, enabled: true, text }],
  };
  const compiled = compileRuleset(rs).rules;
  assert.equal(compiled.length, 1);
  return compiled[0];
}

test("r-ato-02-v2 compiles to spec shape", () => {
  const rule = compileOne("r-ato-02-v2", ATO_02_TEXT);
  assert.deepEqual(rule.when, ATO_02_EXPECTED_WHEN);
  assert.deepEqual(rule.then, {
    decision: "DECLINE",
    reason: "ACCOUNT_TAKEOVER",
    freeze: true,
  });
  assert.equal(rule.stop, true);
});

test("r-ato-03 compiles to spec shape", () => {
  const rule = compileOne("r-ato-03", ATO_03_TEXT);
  assert.deepEqual(rule.when, {
    all: [
      { fact: "f.failed_logins_45m", op: "gte", value: 2 },
      { fact: "f.mins_since_sim_swap", op: "lte", value: 60 },
    ],
  });
  assert.deepEqual(rule.then, {
    decision: "HOLD",
    reason: "ACCOUNT_TAKEOVER",
    freeze: false,
  });
  assert.equal(rule.stop, false);
});

test("r-ato-02-v1 compiles to spec shape", () => {
  const rule = compileOne("r-ato-02-v1", ATO_02_TEXT);
  assert.deepEqual(rule.when, ATO_02_EXPECTED_WHEN);
  assert.equal(rule.then.decision, "DECLINE");
  assert.equal(rule.then.freeze, true);
  assert.equal(rule.stop, true);
});

for (const [label, text, expectedFreeze] of [
  [
    "with leading and",
    "If the customer's SIM was swapped 60 minutes ago or less, then " +
      "decline it as an account takeover, and freeze the account, and " +
      "don't check any further rules.",
    true,
  ],
  [
    "without leading and",
    "If the customer's SIM was swapped 60 minutes ago or less, then " +
      "decline it as an account takeover, freeze the account, and don't " +
      "check any further rules.",
    true,
  ],
  [
    "no freeze",
    "If the customer's SIM was swapped 60 minutes ago or less, then " +
      "decline it as an account takeover, and don't check any further " +
      "rules.",
    false,
  ],
]) {
  test(`freeze phrase tolerates missing connective (${label})`, () => {
    const rule = compileOne("R-1", text);
    assert.equal(rule.then.freeze, expectedFreeze);
  });
}

test("freeze is ignored for non-decline rules", () => {
  const rule = compileOne(
    "R-1",
    "If the customer's SIM was swapped 60 minutes ago or less, then hold " +
      "it for the analysts as mule activity and freeze the account."
  );
  assert.equal(rule.then.decision, "HOLD");
  assert.equal(rule.then.freeze, false);
});

test("disabled rules are skipped entirely", () => {
  const rs = {
    version: "v",
    default: { decision: "APPROVE", reason: "NONE" },
    rules: [
      {
        id: "R-OFF",
        priority: 1,
        enabled: false,
        text: "this text is not a valid rule at all",
      },
      { id: "R-ON", priority: 2, enabled: true, text: ATO_03_TEXT },
    ],
  };
  const compiled = compileRuleset(rs).rules;
  assert.deepEqual(
    compiled.map((r) => r.id),
    ["R-ON"]
  );
});

test("rules are ordered by priority then id", () => {
  const rs = {
    version: "v",
    default: { decision: "APPROVE", reason: "NONE" },
    rules: [
      { id: "R-B", priority: 5, enabled: true, text: ATO_03_TEXT },
      { id: "R-A", priority: 5, enabled: true, text: ATO_03_TEXT },
      { id: "R-C", priority: 1, enabled: true, text: ATO_03_TEXT },
    ],
  };
  const compiled = compileRuleset(rs).rules;
  assert.deepEqual(
    compiled.map((r) => r.id),
    ["R-C", "R-A", "R-B"]
  );
});

test("uncompilable text raises CompilationError", () => {
  assert.throws(
    () =>
      compileOne(
        "R-BAD",
        "the customer has a high risk score, then decline it"
      ),
    CompilationError
  );
});
