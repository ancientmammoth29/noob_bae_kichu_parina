/**
 * Replay a saved night file against the service and compare answers.
 *
 *   node tests/replay.js Night_Watch_Night_0.json
 */

import fs from "node:fs";
import { NightWatchService } from "../src/service.js";

const GRADED_FIELDS = [
  "decision",
  "reason_codes",
  "matched_rules",
  "actions",
  "balance_after",
  "facts",
];

function deepEqual(a, b) {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== typeof b) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => deepEqual(v, b[i]));
  }
  if (typeof a === "object" && !Array.isArray(a) && !Array.isArray(b)) {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    return (
      ka.length === kb.length &&
      ka.every((k) => k in b && deepEqual(a[k], b[k]))
    );
  }
  return false;
}

export function compare(expected, actual) {
  const problems = [];
  for (const field of GRADED_FIELDS) {
    if (!(field in expected)) continue;
    const exp = expected[field];
    const got = actual[field];
    if (field === "facts") {
      const expF = exp || {};
      const gotF = got || {};
      const keys = new Set([...Object.keys(expF), ...Object.keys(gotF)]);
      for (const key of keys) {
        const ev = key in expF ? expF[key] : "<absent>";
        const gv = key in gotF ? gotF[key] : "<absent>";
        if (!deepEqual(ev, gv)) {
          problems.push(
            `facts[${key}]: expected ${JSON.stringify(ev)} got ${JSON.stringify(gv)}`
          );
        }
      }
      continue;
    }
    if (!deepEqual(exp, got)) {
      problems.push(
        `${field}: expected ${JSON.stringify(exp)} got ${JSON.stringify(got)}`
      );
    }
  }
  return problems;
}

export async function replay(targetPath, verbose = true) {
  const night = JSON.parse(fs.readFileSync(targetPath, "utf8"));
  const service = new NightWatchService();

  const deliveries = night.deliveries;
  let totalChecks = 0;
  let totalPass = 0;
  const failures = [];

  for (const delivery of deliveries) {
    const event = delivery.event;
    const body = Buffer.from(JSON.stringify(event), "utf8");
    const answer = await service.handle(body);
    const expectedStatus = delivery.status ?? 200;
    const expectedBody = delivery.body ?? null;

    totalChecks += 1;
    if (answer.status === expectedStatus) {
      totalPass += 1;
    } else {
      failures.push(
        `seq=${event.seq} type=${event.type}: status expected ${expectedStatus} got ${answer.status} body=${JSON.stringify(answer.body)}`
      );
    }

    if (expectedBody !== null && answer.status === 200) {
      const problems = compare(expectedBody, answer.body || {});
      if (problems.length > 0) {
        totalChecks += problems.length;
        failures.push(
          `seq=${event.seq} type=${event.type}:\n    ${problems.join("\n    ")}`
        );
      } else {
        const n = GRADED_FIELDS.filter((f) => f in expectedBody).length;
        totalChecks += n;
        totalPass += n;
      }
    } else if (expectedBody !== null) {
      const expErr = expectedBody.error;
      const gotErr = (answer.body || {}).error;
      totalChecks += 1;
      if (expErr === gotErr) {
        totalPass += 1;
      } else {
        failures.push(
          `seq=${event.seq}: error expected ${JSON.stringify(expErr)} got ${JSON.stringify(gotErr)}`
        );
      }
    }

    if (verbose) {
      console.log(
        `seq=${event.seq} ${String(event.type).padEnd(15)} -> ${answer.status} ${JSON.stringify(answer.body).slice(0, 160)}`
      );
    }
  }

  console.log(`\nchecks passed: ${totalPass}/${totalChecks}`);
  if (failures.length > 0) {
    console.log("\nFAILURES:");
    for (const f of failures) console.log("  " + f);
    return 1;
  }
  return 0;
}

const target = process.argv[2] || "Night_Watch_Night_0.json";
replay(target).then((code) => process.exit(code));
