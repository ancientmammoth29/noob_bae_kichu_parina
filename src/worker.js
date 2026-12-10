/**
 * Cloudflare Worker entrypoint + SQLite-backed Durable Object export.
 */

import { DurableObject } from "cloudflare:workers";
import { NightWatchSessionCore, handleWorkerFetch } from "./do_core.js";

export class NightWatchSession extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.core = new NightWatchSessionCore(ctx.storage.sql);
    ctx.blockConcurrencyWhile(async () => {
      this.core._ensureLoaded();
    });
  }

  async fetch(request) {
    return this.core.fetch(request);
  }
}

export default {
  async fetch(request, env) {
    return handleWorkerFetch(request, env);
  },
};
