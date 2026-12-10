/**
 * Check that every keyword in the tables has a phrase the compiler knows.
 *
 *   node tests/probe_all_facts.js
 */

import { CompilationError, _parseCondition } from "../src/compiler.js";
import { BUILTIN_FACTS, FEATURES } from "../src/keywords.js";

const OUT =
  "outgoing payments (transfers, MFS cash-outs, card payments or bill " +
  "payments) from the same account";

const CONDITIONS = {
  "f.agents_90m":
    "the number of distinct agents used for MFS cash-outs from the same account in the 90 minutes before this one is 2 or more",
  "f.bills_20m":
    "the number of bill payments from the same account in the 20 minutes before this one is 2 or more",
  "f.card_30m":
    "the number of card transactions on the same card in the 30 minutes before this one is 2 or more",
  "f.card_cnt_5m":
    "the number of card transactions on the same card in the 5 minutes before this one is 2 or more",
  "f.card_count_10m":
    "the number of card transactions on the same card in the 10 minutes before this one is 2 or more",
  "f.card_txn_15m":
    "the number of card transactions on the same card in the 15 minutes before this one is 2 or more",
  "f.card_max_120m":
    "the largest card payment on the same card in the 120 minutes before this one is 5000 or more",
  "f.card_max_30m":
    "the largest card payment on the same card in the 30 minutes before this one is 5000 or more",
  "f.cash_count_60m":
    "the number of MFS cash-outs by the same customer in the 60 minutes before this one is 2 or more",
  "f.cash_max_45m":
    "the largest MFS cash-out from the same account in the 45 minutes before this one is 5000 or more",
  "f.cashouts_10m":
    "the number of MFS cash-outs from the same account in the 10 minutes before this one is 2 or more",
  "f.cp_senders_30m":
    "the number of distinct senders that have sent money to the same payee in the 30 minutes before this one is 2 or more",
  "f.cust_amt_60m":
    "the total amount of transfers and log-ins for the same customer in the 60 minutes before this one is 5000 or more",
  "f.dev_big_60m":
    "the number of outgoing payments of 10000 Taka or more from the same device in the 60 minutes before this one is 2 or more",
  "f.dev_fail_30m":
    "the number of failed log-ins on the same device in the 30 minutes before this one is 2 or more",
  "f.dev_people_60m":
    "the number of distinct customers who have used the same device in the 60 minutes before this one is 2 or more",
  "f.devices_60m":
    "the number of distinct devices the same customer has used in the 60 minutes before this one is 2 or more",
  "f.failed_25m":
    "the number of failed log-ins for the same customer in the 25 minutes before this one is 2 or more",
  "f.failed_logins_20m":
    "the customer has failed to log in 2 or more times in the 20 minutes before this event",
  "f.failed_logins_30m":
    "the customer has failed to log in 2 or more times in the 30 minutes before this event",
  "f.failed_logins_45m":
    "the customer has failed to log in 2 or more times in the 45 minutes before this event",
  "f.failed_logins_60m":
    "the customer has failed to log in 2 or more times in the 60 minutes before this event",
  "f.last_memo":
    'the memo of the latest transfer from the same account is "gift"',
  "f.last_out_memo":
    'the memo of the latest outgoing payment from the same account is "gift"',
  "f.last_reset_method":
    'the method of the latest password reset for the same customer is "CALL_CENTER"',
  "f.mins_since_device_change":
    "the minutes since the customer's latest device change is 60 or less",
  "f.mins_since_fail":
    "the minutes since the customer's latest failed login is 60 or less",
  "f.mins_since_login":
    "the minutes since the customer's latest successful login is 60 or less",
  "f.mins_since_out":
    "the minutes since the latest outgoing payment on the same account is 60 or less",
  "f.mins_since_reset":
    "the minutes since the customer's latest password reset is 60 or less",
  "f.mins_since_sim_swap":
    "the minutes since the customer's latest SIM swap is 60 or less",
  "f.new_device":
    'the new device id from the latest device change for the same customer is "D-2"',
  "f.out_cnt_60m": `the number of ${OUT} in the 60 minutes before this one is 2 or more`,
  "f.out_count_10m": `the number of ${OUT} in the 10 minutes before this one is 2 or more`,
  "f.out_count_15m": `the number of ${OUT} in the 15 minutes before this one is 2 or more`,
  "f.out_count_20m": `the number of ${OUT} in the 20 minutes before this one is 2 or more`,
  "f.out_count_25m": `the number of ${OUT} in the 25 minutes before this one is 2 or more`,
  "f.out_count_30m": `the number of ${OUT} in the 30 minutes before this one is 2 or more`,
  "f.out_new_sum_90m":
    "the total amount of transfers to payees they have never paid before in the 90 minutes before this one is 5000 or more",
  "f.out_sum_15m": `the total amount of ${OUT} in the 15 minutes before this one is 5000 or more`,
  "f.out_sum_30m": `the total amount of ${OUT} in the 30 minutes before this one is 5000 or more`,
  "f.out_sum_60m": `the total amount of ${OUT} in the 60 minutes before this one is 5000 or more`,
  "f.out_sum_90m": `the total amount of ${OUT} in the 90 minutes before this one is 5000 or more`,
  "f.out_sum_30m_inc": `the total amount of ${OUT} in the 30 minutes before this one, including this one, is 5000 or more`,
  "f.payers_60m":
    "the number of distinct payers that have paid the same payee in the 60 minutes before this one is 2 or more",
  "f.senders_15m":
    "the number of distinct senders that have sent money to the same payee in the 15 minutes before this one is 2 or more",
  "f.senders_to_cp_60m":
    "the number of distinct senders that have sent money to the same payee in the 60 minutes before this one is 2 or more",
  "f.small_card_10m":
    "the number of card transactions of 100 Taka or less on the same card in the 10 minutes before this one is 2 or more",
  "f.tr_max_60m":
    "the largest transfer from the same account in the 60 minutes before this one is 5000 or more",
  "account.balance": "the available balance of the account is 50000 or less",
  "txn.hour": "the hour of the day of the event is 22",
  "txn.geo_is_home": "the event's geo is the customer's home geo",
  "txn.amount_pct_of_monthly_avg":
    "the amount as a percentage of the customer's average monthly out is 100 or more",
  "counterparty.is_new":
    "it's a transfer to a payee this customer has never paid before",
  "counterparty.first_seen_days":
    "the number of days since the customer first paid this payee is 30 or less",
  "counterparty.confirmed_fraud": "the payee is a confirmed fraudster",
  "counterparty.mins_since_beneficiary_add":
    "the number of minutes since the customer last added this payee as a beneficiary is 30 or less",
};

function factsOf(node) {
  const out = new Set();
  const stack = [node];
  while (stack.length > 0) {
    const cur = stack.pop();
    if (!cur || typeof cur !== "object") continue;
    if ("all" in cur) stack.push(...cur.all);
    else if ("any" in cur) stack.push(...cur.any);
    else if ("not" in cur) stack.push(cur.not);
    else if ("fact" in cur) out.add(cur.fact);
  }
  return out;
}

function main() {
  const missing = [];
  for (const [name, condition] of Object.entries(CONDITIONS)) {
    let facts = new Set();
    let err = null;
    try {
      facts = factsOf(_parseCondition(condition));
    } catch (exc) {
      if (exc instanceof CompilationError) {
        err = exc.message;
      } else {
        throw exc;
      }
    }
    const ok = facts.has(name);
    if (!ok) {
      missing.push([name, condition, [...facts].sort(), err]);
    }
    console.log(
      `${ok ? "OK " : "MISS"}  ${name.padEnd(42)} -> ${JSON.stringify([...facts].sort())}` +
        (err ? `  [${err}]` : "")
    );
  }

  console.log();
  const known = new Set(Object.keys(CONDITIONS));
  for (const name of [...new Set([...Object.keys(FEATURES), ...BUILTIN_FACTS])].sort()) {
    if (!known.has(name)) {
      console.log("NO CONDITION DEFINED FOR:", name);
    }
  }

  if (missing.length > 0) {
    console.log(`\n${missing.length} conditions did not resolve:`);
    for (const [name, condition, facts, err] of missing) {
      console.log(`  ${name}: ${JSON.stringify(facts)} ${err || ""}`);
      console.log(`      <- ${condition.slice(0, 100)}`);
    }
    process.exit(1);
  }
  console.log("\nall keywords resolve");
}

main();
