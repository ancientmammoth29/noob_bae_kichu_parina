/**
 * Probe which fact patterns match a given phrase.
 *
 *   node tests/probe_phrases.js
 */

import { findFacts } from "../src/phrases.js";

const PHRASES = [
  "the customer's latest SIM swap was 60 minutes ago or less",
  "their SIM was swapped 60 minutes ago or less",
  "the customer has failed to log in 2 or more times in the 45 minutes before this event",
  "the account has already sent 1 or more outgoing payments (transfers, MFS cash-outs, card payments or bill payments) in the 10 minutes before this one",
  "the amount is 50000 Taka or more",
  "the amount is at least 50000 Taka",
  "it's a transfer to a payee they have never paid before",
  "it's a transfer to a payee this customer has never paid before",
];

for (const p of PHRASES) {
  const { matches } = findFacts(p);
  console.log(JSON.stringify(p));
  for (const [s, e, fact] of matches) {
    console.log(`    -> ${fact}   [${JSON.stringify(p.slice(s, e))}]`);
  }
  if (matches.length === 0) {
    console.log("    -> (no match)");
  }
}
