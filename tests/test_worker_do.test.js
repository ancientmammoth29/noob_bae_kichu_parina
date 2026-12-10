import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { NightWatchSessionCore, handleWorkerFetch } from "../src/do_core.js";
import {
  analystVerdict,
  config,
  minutes,
  rule,
  ruleset,
  sessionStart,
  simSwap,
  transfer,
} from "./helpers.js";

function makeDoSql(db) {
  return {
    exec(query, ...params) {
      const trimmed = query.trim();
      if (/^SELECT\b/i.test(trimmed)) {
        const rows = db.prepare(trimmed).all(...params);
        return {
          toArray: () => rows,
          one: () => {
            if (rows.length === 0) throw new Error("Expected one row");
            return rows[0];
          },
        };
      }
      db.prepare(trimmed).run(...params);
      return { toArray: () => [] };
    },
  };
}

function makeFakeEnv() {
  const dbs = new Map();
  const cores = new Map();

  const getCore = (id) => {
    if (!dbs.has(id)) {
      dbs.set(id, new DatabaseSync(":memory:"));
    }
    if (!cores.has(id)) {
      cores.set(id, new NightWatchSessionCore(makeDoSql(dbs.get(id))));
    }
    return cores.get(id);
  };

  return {
    env: {
      NIGHT_WATCH_SESSION: {
        idFromName(name) {
          return name;
        },
        get(id) {
          return {
            fetch(url, init) {
              const req =
                url instanceof Request ? url : new Request(url, init);
              return getCore(id).fetch(req);
            },
          };
        },
      },
    },
    evict(sessionId) {
      cores.delete(sessionId);
    },
  };
}

async function callWorker(env, path, { method = "POST", body = null } = {}) {
  const init = { method };
  if (body !== null) {
    init.body = typeof body === "string" ? body : JSON.stringify(body);
    init.headers = { "content-type": "application/json" };
  }
  const req = new Request(`https://night-watch.workers.dev${path}`, init);
  const res = await handleWorkerFetch(req, env);
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

test("worker health and root endpoints respond immediately", async () => {
  const { env } = makeFakeEnv();
  const h = await callWorker(env, "/health", { method: "GET" });
  assert.equal(h.status, 200);
  assert.deepEqual(h.body, { status: "ok" });

  const root = await callWorker(env, "/", { method: "GET" });
  assert.equal(root.status, 200);
  assert.deepEqual(root.body, { service: "night-watch", status: "ok" });

  const notFound = await callWorker(env, "/nope", { method: "GET" });
  assert.equal(notFound.status, 404);
});

test("worker edge validates malformed JSON and missing session", async () => {
  const { env } = makeFakeEnv();

  const badJson = await callWorker(env, "/decide", { body: "{bad" });
  assert.equal(badJson.status, 400);
  assert.deepEqual(badJson.body, { error: "MALFORMED_JSON" });

  const unknownSess = await callWorker(env, "/decide", {
    body: transfer(2, 1000, { session_id: "S-MISSING" }),
  });
  assert.equal(unknownSess.status, 400);
  assert.deepEqual(unknownSess.body, { error: "UNKNOWN_SESSION" });
});

test("worker durable object survives eviction via SQLite rehydration", async () => {
  const { env, evict } = makeFakeEnv();
  const rules = ruleset(
    rule(
      "R-ATO",
      "The customer's SIM was swapped 60 minutes ago or less, then hold it for the analysts as an account takeover."
    )
  );

  const startRes = await callWorker(env, "/decide", {
    body: sessionStart({ session_id: "S-EVICT", cfg: config({ rules }) }),
  });
  assert.equal(startRes.status, 200);

  await callWorker(env, "/decide", {
    body: simSwap(2, { session_id: "S-EVICT", ts: minutes(2) }),
  });

  // Gap: seq 3 is skipped, seq 4 runs after gap timeout.
  const t4 = transfer(4, 20000, {
    session_id: "S-EVICT",
    ts: minutes(4),
    cp_account: "X-EVICT",
  });
  const res4 = await callWorker(env, "/decide", { body: t4 });
  assert.equal(res4.status, 200);
  assert.equal(res4.body.decision, "HOLD");
  assert.equal(res4.body.balance_after, 80000);

  // Simulate Cloudflare evicting the DO instance from memory!
  evict("S-EVICT");

  // Duplicate seq 4 after DO eviction must repeat verbatim without double reserving!
  const dup4 = await callWorker(env, "/decide", {
    body: { ...t4, received_at: minutes(10) },
  });
  assert.equal(dup4.status, 200);
  assert.deepEqual(dup4.body, res4.body);

  // Late seq 3 after DO eviction must still return 409 STALE_SEQ!
  const stale3 = await callWorker(env, "/decide", {
    body: transfer(3, 1000, { session_id: "S-EVICT" }),
  });
  assert.equal(stale3.status, 409);
  assert.deepEqual(stale3.body, { error: "STALE_SEQ" });

  // Analyst FRAUD verdict after DO eviction releases the hold & marks payee as fraud!
  const verdictRes = await callWorker(env, "/decide", {
    body: analystVerdict(5, 4, "FRAUD", { session_id: "S-EVICT" }),
  });
  assert.equal(verdictRes.status, 200);

  evict("S-EVICT");

  // Next transfer to X-EVICT reflects restored balance 100000 and fraud_payees!
  const res6 = await callWorker(env, "/decide", {
    body: transfer(6, 5000, {
      session_id: "S-EVICT",
      ts: minutes(6),
      cp_account: "X-EVICT",
    }),
  });
  assert.equal(res6.status, 200);
  assert.equal(res6.body.balance_after, 95000);
});

test("worker durable object handles 30-request rush hour concurrently", async () => {
  const { env } = makeFakeEnv();
  await callWorker(env, "/decide", {
    body: sessionStart({ session_id: "S-BURST" }),
  });

  const reqs = [];
  for (let seq = 2; seq < 32; seq++) {
    reqs.push(
      callWorker(env, "/decide", {
        body: transfer(seq, 1000, { session_id: "S-BURST" }),
      })
    );
  }
  const answers = await Promise.all(reqs);
  assert.ok(answers.every((a) => a.status === 200));
  const balances = new Set(answers.map((a) => a.body.balance_after));
  assert.equal(balances.size, 30);
  assert.equal(answers[answers.length - 1].body.balance_after, 70000);
});
