import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { CompilationError, compileRuleset } from "../src/compiler.js";
import { NightWatchSessionCore, handleWorkerFetch } from "../src/do_core.js";
import { canonicalPayload } from "../src/service.js";
import {
  Client,
  config,
  rule,
  rulesUpdate,
  ruleset,
  sessionStart,
  transfer,
} from "./helpers.js";

function makeDoSql(db) {
  return {
    exec(query, ...params) {
      const trimmed = query.trim();
      if (/^SELECT\b/i.test(trimmed)) {
        const rows = db.prepare(trimmed).all(...params);
        return { toArray: () => rows };
      }
      db.prepare(trimmed).run(...params);
      return { toArray: () => [] };
    },
  };
}

function makeFakeEnv() {
  const dbs = new Map();
  const cores = new Map();
  return {
    NIGHT_WATCH_SESSION: {
      idFromName: (name) => name,
      get: (id) => ({
        fetch(url, init) {
          if (!dbs.has(id)) dbs.set(id, new DatabaseSync(":memory:"));
          if (!cores.has(id)) {
            cores.set(id, new NightWatchSessionCore(makeDoSql(dbs.get(id))));
          }
          const req = url instanceof Request ? url : new Request(url, init);
          return cores.get(id).fetch(req);
        },
      }),
    },
  };
}

test("prototype keys like toString and __proto__ cannot bypass account checks or pollute Object.prototype", async () => {
  const client = new Client();
  await client.start();

  const keys = ["toString", "constructor", "hasOwnProperty", "__proto__"];
  for (let i = 0; i < keys.length; i++) {
    const res = await client.send(transfer(2 + i, 1000, { account_id: keys[i] }));
    assert.equal(res.status, 400);
    assert.deepEqual(res.body, { error: "UNKNOWN_ACCOUNT" });
  }

  assert.equal({}.polluted, undefined);
});

test("prototype keys in counterparty do not trigger confirmed_fraud", async () => {
  const client = new Client();
  const rules = ruleset(
    rule(
      "R-FRAUD",
      "The payee is a confirmed fraudster, then decline it as mule activity."
    )
  );
  await client.start({ cfg: config({ rules }) });

  const res = await client.send(transfer(2, 1000, { cp_account: "toString" }));
  assert.equal(res.status, 200);
  assert.equal(res.body.facts["counterparty.confirmed_fraud"], false);
  assert.equal(res.body.decision, "APPROVE");
});

test("canonicalPayload preserves __proto__ own keys without prototype pollution", async () => {
  const p1 = JSON.parse('{"session_id":"S-1","seq":2,"__proto__":{"a":1}}');
  const p2 = JSON.parse('{"session_id":"S-1","seq":2,"__proto__":{"b":2}}');
  assert.notEqual(canonicalPayload(p1), canonicalPayload(p2));
  assert.equal({}.a, undefined);

  const client = new Client();
  await client.start();
  const ev1 = JSON.parse(
    JSON.stringify(transfer(2, 1000)).replace(
      "{",
      '{"__proto__":{"marker":1},'
    )
  );
  const ev2 = JSON.parse(
    JSON.stringify(transfer(2, 1000)).replace(
      "{",
      '{"__proto__":{"marker":2},'
    )
  );
  const first = await client.send(ev1);
  assert.equal(first.status, 200);
  const second = await client.send(ev2);
  assert.equal(second.status, 409);
  assert.deepEqual(second.body, { error: "PAYLOAD_MISMATCH" });
});

test("precision-unsafe integers (> MAX_SAFE_INTEGER) are rejected", async () => {
  const client = new Client();
  await client.start();
  const res = await client.send(transfer(2, 1e20));
  assert.equal(res.status, 400);
  assert.deepEqual(res.body, { error: "INVALID_FIELD" });
});

test("excessive gap_timeout_ms and huge seq jumps are rejected", async () => {
  const client = new Client();
  const badCfg = config({ gap_timeout_ms: 999999999 });
  const badStart = await client.start({ cfg: badCfg });
  assert.equal(badStart.status, 400);
  assert.deepEqual(badStart.body, { error: "INVALID_FIELD" });

  await client.start({ cfg: config({ gap_timeout_ms: 0 }) });
  const hugeJump = await client.send(transfer(10000000, 1000));
  assert.equal(hugeJump.status, 400);
  assert.deepEqual(hugeJump.body, { error: "INVALID_FIELD" });
});

test("deeply nested conditions and oversized rule texts fail cleanly with CompilationError", async () => {
  const deepText =
    "If " +
    "it is not the case that ".repeat(80) +
    "the amount is 1000 or more, then decline it as card testing.";
  assert.throws(
    () =>
      compileRuleset({
        version: "v",
        default: { decision: "APPROVE", reason: "NONE" },
        rules: [{ id: "R-DEEP", priority: 1, enabled: true, text: deepText }],
      }),
    CompilationError
  );

  const client = new Client();
  await client.start();
  const hugeRuleRes = await client.send(
    rulesUpdate(
      2,
      ruleset(
        rule(
          "R-HUGE",
          "If " + "the amount is 1000 or more and ".repeat(700) + "the amount is 1 or more, then decline it as card testing."
        )
      )
    )
  );
  assert.equal(hugeRuleRes.status, 422);
  assert.deepEqual(hugeRuleRes.body, { error: "COMPILATION_FAILED" });
});

test("worker enforces body size limit, security headers, and DO validates payloads directly", async () => {
  const env = makeFakeEnv();

  const healthRes = await handleWorkerFetch(
    new Request("https://night-watch.workers.dev/health"),
    env
  );
  assert.equal(healthRes.headers.get("x-content-type-options"), "nosniff");
  assert.equal(healthRes.headers.get("cache-control"), "no-store");

  const hugeBody = "x".repeat(1024 * 1024 + 10);
  const bigRes = await handleWorkerFetch(
    new Request("https://night-watch.workers.dev/decide", {
      method: "POST",
      body: hugeBody,
    }),
    env
  );
  assert.equal(bigRes.status, 413);
  assert.deepEqual(await bigRes.json(), { error: "PAYLOAD_TOO_LARGE" });

  // Direct DO fetch call with invalid event must still run validateEvent
  const doCore = new NightWatchSessionCore(
    makeDoSql(new DatabaseSync(":memory:"))
  );
  const directInvalid = await doCore.fetch(
    new Request("https://nightwatch.internal/decide", {
      method: "POST",
      body: JSON.stringify({ event: { bad: true }, etype: "TRANSFER" }),
    })
  );
  assert.equal(directInvalid.status, 400);
  assert.deepEqual(await directInvalid.json(), { error: "MISSING_FIELD" });
});
