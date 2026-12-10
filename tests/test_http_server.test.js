import test from "node:test";
import assert from "node:assert/strict";
import { MAX_BODY_BYTES, createApp } from "../src/server.js";
import { sessionStart, transfer } from "./helpers.js";

test("standalone Node HTTP server handles /health, /decide, security headers, and 413 limit", async () => {
  const { server } = createApp();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const health = await fetch(`${baseUrl}/health`);
    assert.equal(health.status, 200);
    assert.equal(health.headers.get("x-content-type-options"), "nosniff");
    assert.equal(health.headers.get("cache-control"), "no-store");
    assert.deepEqual(await health.json(), { status: "ok" });

    const startRes = await fetch(`${baseUrl}/decide`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(sessionStart({ session_id: "S-HTTP" })),
    });
    assert.equal(startRes.status, 200);
    assert.equal((await startRes.json()).decision, "ACK");

    const txRes = await fetch(`${baseUrl}/decide`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(transfer(2, 15000, { session_id: "S-HTTP" })),
    });
    assert.equal(txRes.status, 200);
    const txBody = await txRes.json();
    assert.equal(txBody.decision, "APPROVE");
    assert.equal(txBody.balance_after, 85000);

    const tooBig = await fetch(`${baseUrl}/decide`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "a".repeat(MAX_BODY_BYTES + 16),
    });
    assert.equal(tooBig.status, 413);
    assert.deepEqual(await tooBig.json(), { error: "PAYLOAD_TOO_LARGE" });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
