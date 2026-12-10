import test from "node:test";
import assert from "node:assert/strict";
import {
  Client,
  analystVerdict,
  config,
  login,
  minutes,
  rule,
  ruleset,
  simSwap,
  transfer,
} from "./helpers.js";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("duplicate event repeats the first answer", async () => {
  const client = new Client();
  await client.start();
  const first = await client.send(transfer(2, 1000));
  const second = await client.send(transfer(2, 1000));
  assert.equal(second.status, first.status);
  assert.deepEqual(second.body, first.body);
});

test("duplicate ignores received_at", async () => {
  const client = new Client();
  await client.start();
  const event = transfer(2, 1000);
  const first = await client.send(event);
  const echo = { ...event, received_at: "2026-12-10T23:59:59+06:00" };
  const second = await client.send(echo);
  assert.equal(second.status, 200);
  assert.deepEqual(second.body, first.body);
});

test("duplicate does not double spend", async () => {
  const client = new Client();
  await client.start();
  await client.send(transfer(2, 30000));
  await client.send(transfer(2, 30000));
  const sess = client.service.store.get("S-1");
  assert.equal(sess.availableBalance("A-1"), 70000);
});

test("same seq different payload is mismatch", async () => {
  const client = new Client();
  await client.start();
  await client.send(transfer(2, 1000));
  const answer = await client.send(transfer(2, 2000));
  assert.equal(answer.status, 409);
  assert.deepEqual(answer.body, { error: "PAYLOAD_MISMATCH" });
});

test("duplicate of 422 repeats 422", async () => {
  const client = new Client();
  await client.start({ cfg: config({ rules: ruleset() }) });
  const broken = {
    session_id: "S-1",
    seq: 2,
    type: "RULES_UPDATE",
    ts: "2026-12-10T22:01:00+06:00",
    received_at: "2026-12-10T22:01:00+06:00",
    rules: ruleset(rule("R-BAD", "nothing compilable here")),
  };
  const first = await client.send(broken);
  assert.equal(first.status, 422);
  const second = await client.send(broken);
  assert.equal(second.status, 422);
  assert.deepEqual(second.body, { error: "COMPILATION_FAILED" });
});

test("out of order events are processed in seq order", async () => {
  const client = new Client();
  await client.start();
  const three = client.send(simSwap(3));
  await sleep(0);
  const two = client.send(login(2));
  const [a2, a3] = await Promise.all([two, three]);
  assert.equal(a2.status, 200);
  assert.equal(a3.status, 200);
  const sess = client.service.store.get("S-1");
  const seqs = sess.history.map((e) => e.event.seq);
  assert.deepEqual(
    seqs,
    [...seqs].sort((a, b) => a - b)
  );
});

test("later event sees earlier history despite arrival order", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-ATO",
      "The customer's SIM was swapped 60 minutes ago or less, then hold it " +
        "for the analysts as an account takeover."
    )
  );
  await client.start({ cfg: config({ rules }) });
  const three = client.send(transfer(3, 1000, { ts: minutes(3) }));
  await sleep(0);
  const two = client.send(simSwap(2, { ts: minutes(2) }));
  await two;
  const a3 = await three;
  assert.equal(a3.body.decision, "HOLD");
  assert.deepEqual(a3.body.reason_codes, ["ACCOUNT_TAKEOVER"]);
});

test("missing event slot is given up after gap timeout", async () => {
  const client = new Client();
  await client.start();
  const started = performance.now();
  const answer = await client.send(transfer(3, 1000));
  const elapsed = (performance.now() - started) / 1000;
  assert.equal(answer.status, 200);
  assert.equal(answer.body.decision, "APPROVE");
  assert.ok(elapsed > 1.4 && elapsed < 4.0, `elapsed=${elapsed}`);
});

test("late copy of given up event is stale", async () => {
  const client = new Client();
  await client.start();
  await client.send(transfer(3, 1000));
  const late = await client.send(transfer(2, 1000));
  assert.equal(late.status, 409);
  assert.deepEqual(late.body, { error: "STALE_SEQ" });
});

test("event arriving within gap timeout is processed", async () => {
  const client = new Client();
  await client.start();
  const three = client.send(transfer(3, 1000));
  await sleep(100);
  const two = client.send(login(2));
  const [a2, a3] = await Promise.all([two, three]);
  assert.equal(a2.status, 200);
  assert.equal(a3.status, 200);
  const sess = client.service.store.get("S-1");
  assert.deepEqual(
    sess.history.map((e) => e.event.seq),
    [1, 2, 3]
  );
});

test("burst of thirty events against one account", async () => {
  const client = new Client();
  await client.start();
  const promises = [];
  for (let seq = 2; seq < 32; seq++) {
    promises.push(client.send(transfer(seq, 1000)));
  }
  const answers = await Promise.all(promises);
  assert.ok(answers.every((a) => a.status === 200));
  const sess = client.service.store.get("S-1");
  assert.equal(sess.availableBalance("A-1"), 70000);
  const balances = new Set(answers.map((a) => a.body.balance_after));
  assert.equal(balances.size, 30);
});

test("concurrent sessions are isolated", async () => {
  const client = new Client();
  await client.start({ session_id: "S-A" });
  await client.start({ session_id: "S-B" });
  await client.seqs([
    transfer(2, 1000, { session_id: "S-A" }),
    transfer(2, 5000, { session_id: "S-B" }),
  ]);
  const a = client.service.store.get("S-A");
  const b = client.service.store.get("S-B");
  assert.equal(a.availableBalance("A-1"), 99000);
  assert.equal(b.availableBalance("A-1"), 95000);
  assert.equal(a.history.length, 2);
  assert.equal(b.history.length, 2);
});

test("out of order across sessions runs concurrently", async () => {
  const client = new Client();
  await client.start({ session_id: "S-A" });
  await client.start({ session_id: "S-B" });
  const results = await Promise.all([
    client.send(transfer(3, 1000, { session_id: "S-A" })),
    client.send(transfer(2, 1000, { session_id: "S-B" })),
  ]);
  assert.ok(results.every((r) => r.status === 200));
});

test("verdict for future event has no effect", async () => {
  const client = new Client();
  await client.start();
  await client.send(analystVerdict(2, 99, "FRAUD"));
  const sess = client.service.store.get("S-1");
  assert.equal(sess.availableBalance("A-1"), 100000);
});

test("repeated verdicts change nothing more", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-HOLD",
      "The amount is 1000 Taka or more, then hold it for the analysts as mule activity."
    )
  );
  await client.start({ cfg: config({ rules }) });
  await client.send(transfer(2, 30000));
  await client.send(analystVerdict(3, 2, "FRAUD"));
  await client.send(analystVerdict(4, 2, "LEGIT"));
  const sess = client.service.store.get("S-1");
  assert.equal(sess.availableBalance("A-1"), 100000);
});
