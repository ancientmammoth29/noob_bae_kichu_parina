import test from "node:test";
import assert from "node:assert/strict";
import { Client, customer, salary, transfer } from "./helpers.js";

test("malformed json", async () => {
  const client = new Client();
  const answer = await client.send(Buffer.from("{not json"));
  assert.equal(answer.status, 400);
  assert.deepEqual(answer.body, { error: "MALFORMED_JSON" });
});

test("json array is malformed", async () => {
  const client = new Client();
  const answer = await client.send(Buffer.from("[1,2,3]"));
  assert.equal(answer.status, 400);
  assert.deepEqual(answer.body, { error: "MALFORMED_JSON" });
});

test("unknown type", async () => {
  const client = new Client();
  await client.start();
  const answer = await client.send({
    session_id: "S-1",
    seq: 2,
    type: "NOPE",
    ts: "2026-12-10T22:00:00+06:00",
  });
  assert.equal(answer.status, 400);
  assert.deepEqual(answer.body, { error: "UNKNOWN_TYPE" });
});

test("unknown session", async () => {
  const client = new Client();
  const answer = await client.send(
    transfer(2, 1000, { session_id: "S-NOPE" })
  );
  assert.equal(answer.status, 400);
  assert.deepEqual(answer.body, { error: "UNKNOWN_SESSION" });
});

test("missing field", async () => {
  const client = new Client();
  await client.start();
  const event = transfer(2, 1000);
  delete event.amount;
  const answer = await client.send(event);
  assert.equal(answer.status, 400);
  assert.deepEqual(answer.body, { error: "MISSING_FIELD" });
});

test("null field is missing", async () => {
  const client = new Client();
  await client.start();
  const event = transfer(2, 1000);
  event.amount = null;
  const answer = await client.send(event);
  assert.equal(answer.status, 400);
  assert.deepEqual(answer.body, { error: "MISSING_FIELD" });
});

test("non integer amount is invalid", async () => {
  const client = new Client();
  await client.start();
  const event = transfer(2, 1000);
  event.amount = 1000.5;
  const answer = await client.send(event);
  assert.equal(answer.status, 400);
  assert.deepEqual(answer.body, { error: "INVALID_FIELD" });
});

test("non positive amount is invalid", async () => {
  const client = new Client();
  await client.start();
  const event = transfer(2, 1000);
  event.amount = 0;
  const answer = await client.send(event);
  assert.equal(answer.status, 400);
  assert.deepEqual(answer.body, { error: "INVALID_FIELD" });
});

test("unknown rail is invalid", async () => {
  const client = new Client();
  await client.start();
  const event = transfer(2, 1000);
  event.rail = "CARRIER_PIGEON";
  const answer = await client.send(event);
  assert.equal(answer.status, 400);
  assert.deepEqual(answer.body, { error: "INVALID_FIELD" });
});

test("malformed timestamp is invalid", async () => {
  const client = new Client();
  await client.start();
  const event = transfer(2, 1000);
  event.ts = "not-a-timestamp";
  const answer = await client.send(event);
  assert.equal(answer.status, 400);
  assert.deepEqual(answer.body, { error: "INVALID_FIELD" });
});

test("boolean amount is invalid", async () => {
  const client = new Client();
  await client.start();
  const event = transfer(2, 1000);
  event.amount = true;
  const answer = await client.send(event);
  assert.equal(answer.status, 400);
  assert.deepEqual(answer.body, { error: "INVALID_FIELD" });
});

test("unknown account", async () => {
  const client = new Client();
  await client.start();
  const answer = await client.send(
    transfer(2, 1000, { account_id: "A-NOPE" })
  );
  assert.equal(answer.status, 400);
  assert.deepEqual(answer.body, { error: "UNKNOWN_ACCOUNT" });
});

test("unknown internal counterparty account", async () => {
  const client = new Client();
  await client.start();
  const answer = await client.send(
    transfer(2, 1000, { rail: "INTERNAL", cp_account: "A-NOPE" })
  );
  assert.equal(answer.status, 400);
  assert.deepEqual(answer.body, { error: "UNKNOWN_ACCOUNT" });
});

test("external counterparty account is allowed", async () => {
  const client = new Client();
  await client.start();
  const answer = await client.send(
    transfer(2, 1000, { cp_account: "X-999" })
  );
  assert.equal(answer.status, 200);
});

test("invalid event does not take its seq", async () => {
  const client = new Client();
  await client.start();
  const bad = transfer(2, 1000);
  bad.amount = -5;
  const answer = await client.send(bad);
  assert.equal(answer.status, 400);
  const good = await client.send(transfer(2, 1000));
  assert.equal(good.status, 200);
  assert.equal(good.body.decision, "APPROVE");
});

test("invalid event changes no state", async () => {
  const client = new Client();
  await client.start();
  const bad = transfer(2, 1000);
  bad.rail = "NOPE";
  await client.send(bad);
  const sess = client.service.store.get("S-1");
  assert.equal(sess.availableBalance("A-1"), 100000);
  assert.equal(sess.history.length, 1);
});

test("extra unknown fields are ignored", async () => {
  const client = new Client();
  await client.start();
  const event = transfer(2, 1000);
  event.surprise = { nested: [1, 2, 3] };
  event.another = "value";
  const answer = await client.send(event);
  assert.equal(answer.status, 200);
});

test("missing first_seen key is missing field", async () => {
  const client = new Client();
  await client.start();
  const event = transfer(2, 1000);
  delete event.counterparty.first_seen;
  const answer = await client.send(event);
  assert.equal(answer.status, 400);
  assert.deepEqual(answer.body, { error: "MISSING_FIELD" });
});

test("null first_seen is allowed", async () => {
  const client = new Client();
  await client.start();
  const event = transfer(2, 1000, { first_seen: null });
  const answer = await client.send(event);
  assert.equal(answer.status, 200);
});

test("unknown customer segment is invalid", async () => {
  const client = new Client();
  await client.start();
  const event = transfer(2, 1000, { cust: customer({ segment: "ROBOTS" }) });
  const answer = await client.send(event);
  assert.equal(answer.status, 400);
  assert.deepEqual(answer.body, { error: "INVALID_FIELD" });
});

test("bad verdict value is invalid", async () => {
  const client = new Client();
  await client.start();
  const event = {
    session_id: "S-1",
    seq: 2,
    type: "ANALYST_VERDICT",
    ts: "2026-12-10T22:01:00+06:00",
    received_at: "2026-12-10T22:01:00+06:00",
    ref_seq: 1,
    verdict: "MAYBE",
  };
  const answer = await client.send(event);
  assert.equal(answer.status, 400);
  assert.deepEqual(answer.body, { error: "INVALID_FIELD" });
});

test("unknown account on money in", async () => {
  const client = new Client();
  await client.start();
  const answer = await client.send(salary(2, 1000, { account_id: "A-NOPE" }));
  assert.equal(answer.status, 400);
  assert.deepEqual(answer.body, { error: "UNKNOWN_ACCOUNT" });
});
