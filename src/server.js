/**
 * Standalone Node.js HTTP server for Night Watch.
 *
 *   node src/server.js              # listens on 0.0.0.0:8080
 *   PORT=9000 node src/server.js
 *
 * Runs in a single process on purpose so a night's state is never split.
 */

import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NightWatchService } from "./service.js";

export const MAX_BODY_BYTES = 1024 * 1024; // 1 MiB

class PayloadTooLargeError extends Error {}

export function createApp(service = new NightWatchService()) {
  const server = http.createServer(async (req, res) => {
    try {
      let url;
      try {
        url = new URL(req.url || "/", "http://127.0.0.1");
      } catch {
        return sendJson(res, 400, { error: "INVALID_URL" });
      }
      const method = (req.method || "GET").toUpperCase();

      if (url.pathname === "/health") {
        if (method !== "GET") {
          return sendJson(res, 405, { error: "METHOD_NOT_ALLOWED" });
        }
        return sendJson(res, 200, { status: "ok" });
      }

      if (url.pathname === "/") {
        if (method !== "GET") {
          return sendJson(res, 405, { error: "METHOD_NOT_ALLOWED" });
        }
        return sendJson(res, 200, { service: "night-watch", status: "ok" });
      }

      if (url.pathname === "/decide") {
        if (method !== "POST") {
          return sendJson(res, 405, { error: "METHOD_NOT_ALLOWED" });
        }
        const declaredLength = Number(req.headers["content-length"]);
        if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
          req.resume();
          return sendJson(res, 413, { error: "PAYLOAD_TOO_LARGE" }, true);
        }
        const chunks = [];
        let totalBytes = 0;
        try {
          for await (const chunk of req) {
            totalBytes += chunk.length;
            if (totalBytes > MAX_BODY_BYTES) {
              req.resume();
              throw new PayloadTooLargeError();
            }
            chunks.push(chunk);
          }
        } catch (err) {
          if (err instanceof PayloadTooLargeError) {
            return sendJson(res, 413, { error: "PAYLOAD_TOO_LARGE" }, true);
          }
          throw err;
        }
        const rawBody = Buffer.concat(chunks);
        const answer = await service.handle(rawBody);
        if (answer.body === null || answer.body === undefined) {
          res.writeHead(answer.status, {
            "x-content-type-options": "nosniff",
            "cache-control": "no-store",
          });
          res.end();
          return;
        }
        return sendJson(res, answer.status, answer.body);
      }

      return sendJson(res, 404, { error: "NOT_FOUND" });
    } catch {
      if (!res.headersSent) {
        return sendJson(res, 500, { error: "INTERNAL_ERROR" });
      }
      res.destroy();
    }
  });

  server.keepAliveTimeout = 30000;
  server.headersTimeout = 35000;
  server.requestTimeout = 30000;
  return { server, service };
}

function sendJson(res, status, body, closeAfter = false, onFinish = null) {
  const payload = JSON.stringify(body);
  const headers = {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload),
    "x-content-type-options": "nosniff",
    "cache-control": "no-store",
  };
  if (closeAfter) {
    headers.connection = "close";
  }
  res.writeHead(status, headers);
  res.end(payload, onFinish || undefined);
}

export function startServer(
  port = parseInt(process.env.PORT || "8080", 10),
  host = process.env.HOST || "0.0.0.0"
) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new RangeError(`Invalid PORT: ${port}`);
  }
  const { server, service } = createApp();
  server.listen(port, host, () => {
    console.log(`Night Watch listening on http://${host}:${port}`);
  });
  return { server, service };
}

const isMain =
  process.argv[1] &&
  path.resolve(fileURLToPath(import.meta.url)).toLowerCase() ===
    path.resolve(process.argv[1]).toLowerCase();

if (isMain) {
  const { server } = startServer();
  for (const sig of ["SIGINT", "SIGTERM"]) {
    process.on(sig, () => {
      server.close(() => process.exit(0));
    });
  }
}
