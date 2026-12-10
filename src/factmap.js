/**
 * Collect the set of facts referenced by a compiled condition tree.
 */

/**
 * Return every fact keyword referenced by `cond`, in first-seen order.
 * @param {Record<string, any>} cond
 * @returns {string[]}
 */
export function collectFacts(cond) {
  const out = [];
  const seen = new Set();

  function walk(node) {
    if (!node || typeof node !== "object" || Array.isArray(node)) {
      return;
    }
    if ("all" in node) {
      for (const child of node.all) {
        walk(child);
      }
      return;
    }
    if ("any" in node) {
      for (const child of node.any) {
        walk(child);
      }
      return;
    }
    if ("not" in node) {
      walk(node.not);
      return;
    }
    const fact = node.fact;
    if (typeof fact === "string" && !seen.has(fact)) {
      seen.add(fact);
      out.push(fact);
    }
  }

  walk(cond);
  return out;
}
