/**
 * English fact phrases.
 *
 * Each fact the rule language can mention has one or more canonical English
 * sayings. The compiler scans a condition clause for these phrases and maps
 * them onto the fact keyword table (`keywords.js`).
 *
 * Patterns are regular expressions applied case-insensitively. Longer /
 * more specific patterns are tried first so that, e.g., "never paid this payee
 * before" wins over a generic "before".
 */

/** @type {Array<[string, string]>} */
export const FACT_PATTERNS = [];

function _p(pattern, fact) {
  FACT_PATTERNS.push([pattern, fact]);
}

// ---------------------------------------------------------------------------
// Generic patterns
// ---------------------------------------------------------------------------

// Counterparty newness
_p(
  String.raw`(?:a\s+)?transfer\s+to\s+a?\s*payee\s+(?:they|the\s+customer|this\s+customer|` +
    String.raw`he|she|this\s+account|the\s+account)\s+(?:has\s+never|have\s+never|had\s+never)` +
    String.raw`\s+(?:paid|transferred\s+to|transferred\s+money\s+to|sent\s+money\s+to|` +
    String.raw`sent\s+payments?\s+to|transferred\s+to)\s+(?:this\s+)?(?:payee|them|him|her|` +
    String.raw`them\s+before)?\s*(?:before)?`,
  "counterparty.is_new"
);
_p(
  String.raw`(?:a\s+)?transfer\s+to\s+a?\s*payee\s+(?:they|the\s+customer|this\s+customer|` +
    String.raw`he|she|this\s+account|the\s+account)\s+(?:has\s+)?never\s+` +
    String.raw`(?:paid|transferred\s+to|sent\s+money\s+to|transferred\s+to)\s+` +
    String.raw`(?:this\s+)?(?:payee|them|him|her)?\s*(?:before)?`,
  "counterparty.is_new"
);
_p(String.raw`(?:the\s+)?payee\s+(?:is|was)\s+new\b`, "counterparty.is_new");
_p(
  String.raw`(?:the\s+)?counterparty\s+(?:is|was)\s+new\b`,
  "counterparty.is_new"
);
_p(String.raw`a\s+(?:new|brand[-\s]?new)\s+payee`, "counterparty.is_new");
_p(
  String.raw`a\s+(?:new|brand[-\s]?new)\s+counterparty`,
  "counterparty.is_new"
);
_p(
  String.raw`a\s+(?:new|brand[-\s]?new)\s+payee\s+account`,
  "counterparty.is_new"
);
_p(
  String.raw`never\s+paid\s+(?:this|that)\s+payee\s+before`,
  "counterparty.is_new"
);
_p(
  String.raw`never\s+paid\s+(?:this|that)\s+counterparty\s+before`,
  "counterparty.is_new"
);
_p(
  String.raw`has\s+never\s+paid\s+(?:this|that|the)\s+(?:payee|counterparty)`,
  "counterparty.is_new"
);
_p(
  String.raw`have\s+never\s+paid\s+(?:this|that|the)\s+(?:payee|counterparty)`,
  "counterparty.is_new"
);
_p(
  String.raw`never\s+(?:sent|transferred)\s+money\s+to\s+(?:this|that|the)\s+payee`,
  "counterparty.is_new"
);
_p(
  String.raw`(?:the\s+)?first\s+time\s+(?:the\s+customer\s+)?(?:is\s+)?` +
    String.raw`(?:paying|pays|transfers|transferred|sends|sent)\s+` +
    String.raw`(?:money\s+)?(?:this|that|the)\s+(?:payee|counterparty)`,
  "counterparty.is_new"
);
_p(
  String.raw`transfer(?:red|s)?\s+to\s+a\s+payee\s+this\s+customer\s+has\s+never\s+paid`,
  "counterparty.is_new"
);
_p(
  String.raw`a\s+payee\s+(?:they|this\s+customer|the\s+customer)\s+have\s+never\s+paid`,
  "counterparty.is_new"
);
_p(
  String.raw`is\s+the\s+first\s+time\s+(?:the\s+customer\s+)?(?:is\s+)?` +
    String.raw`(?:paying|pays|transfers|transferred|sends|sent)\s+` +
    String.raw`(?:money\s+)?(?:this|that|the)\s+(?:payee|counterparty)`,
  "counterparty.is_new"
);
_p(
  String.raw`paying\s+a\s+payee\s+(?:they|the\s+customer|this\s+customer)\s+have\s+never\s+paid`,
  "counterparty.is_new"
);
_p(String.raw`new\s+payee`, "counterparty.is_new");
_p(String.raw`new\s+counterparty`, "counterparty.is_new");
_p(String.raw`unfamiliar\s+payee`, "counterparty.is_new");
_p(String.raw`payee\s+they\s+have\s+never\s+paid`, "counterparty.is_new");
_p(
  String.raw`payee\s+this\s+customer\s+has\s+never\s+paid`,
  "counterparty.is_new"
);
_p(
  String.raw`the\s+customer\s+has\s+never\s+paid\s+(?:this|that|the)\s+(?:payee|counterparty)`,
  "counterparty.is_new"
);

// Counterparty confirmed fraud
_p(
  String.raw`(?:the\s+)?(?:payee|counterparty)\s+(?:is|was|has\s+been)\s+` +
    String.raw`(?:confirmed\s+(?:as\s+)?(?:a\s+)?fraudster|known\s+(?:as\s+)?a\s+fraudster|` +
    String.raw`a\s+confirmed\s+fraudster|fraud)`,
  "counterparty.confirmed_fraud"
);
_p(
  String.raw`a\s+payee\s+(?:that\s+)?(?:the\s+)?analysts?\s+(?:have\s+)?confirmed\s+` +
    String.raw`(?:as\s+)?(?:a\s+)?fraudster`,
  "counterparty.confirmed_fraud"
);
_p(String.raw`counterparty\.confirmed_fraud`, "counterparty.confirmed_fraud");

// Counterparty first_seen_days
_p(
  String.raw`(?:the\s+)?(?:number\s+of\s+)?days\s+since\s+(?:the\s+customer\s+)?` +
    String.raw`(?:first\s+)?(?:paid|sent\s+money\s+to|transferred\s+to)\s+` +
    String.raw`(?:this|that|the)\s+(?:payee|counterparty)`,
  "counterparty.first_seen_days"
);
_p(
  String.raw`how\s+long\s+(?:ago|since)\s+the\s+customer\s+first\s+paid\s+` +
    String.raw`(?:this|that|the)\s+(?:payee|counterparty)`,
  "counterparty.first_seen_days"
);
_p(
  String.raw`days\s+since\s+the\s+customer\s+first\s+paid\s+(?:this|that|the)\s+` +
    String.raw`(?:payee|counterparty)`,
  "counterparty.first_seen_days"
);

// mins since beneficiary add
_p(
  String.raw`(?:the\s+)?(?:number\s+of\s+)?minutes\s+since\s+(?:the\s+customer\s+)?` +
    String.raw`(?:last|most\s+recently)\s+added\s+(?:this|that|the)\s+payee\s+` +
    String.raw`(?:as\s+)?a\s+beneficiary`,
  "counterparty.mins_since_beneficiary_add"
);
_p(
  String.raw`minutes\s+since\s+(?:the\s+customer\s+)?(?:last|most\s+recently)\s+added\s+` +
    String.raw`(?:this|that|the)\s+payee\s+(?:as\s+)?a\s+beneficiary`,
  "counterparty.mins_since_beneficiary_add"
);
_p(
  String.raw`how\s+long\s+(?:ago|since)\s+(?:the\s+customer\s+)?(?:last|most\s+recently)\s+` +
    String.raw`added\s+(?:this|that|the)\s+payee`,
  "counterparty.mins_since_beneficiary_add"
);

// Account balance
_p(
  String.raw`(?:the\s+)?(?:account'?s?\s+)?available\s+balance`,
  "account.balance"
);
_p(
  String.raw`the\s+balance\s+(?:of|on|in)\s+the\s+account`,
  "account.balance"
);
_p(String.raw`account\.balance`, "account.balance");
_p(String.raw`the\s+account\s+balance`, "account.balance");

// txn.hour
_p(
  String.raw`(?:the\s+)?hour\s+of\s+the\s+day\s+(?:of|when|that)\s+(?:the\s+)?` +
    String.raw`(?:event|transaction|payment)\s*(?:happened|occurred|was)?`,
  "txn.hour"
);
_p(
  String.raw`(?:the\s+)?hour\s+of\s+the\s+day\s+(?:of|when|that)\s+this\s+(?:event|` +
    String.raw`transaction|payment)\s*(?:happened|occurred|was)?`,
  "txn.hour"
);
_p(
  String.raw`(?:the\s+)?time\s+of\s+day\s+(?:of|when)\s+(?:the\s+)?` +
    String.raw`(?:event|transaction|payment)`,
  "txn.hour"
);
_p(String.raw`txn\.hour`, "txn.hour");
_p(String.raw`hour\s+of\s+the\s+day`, "txn.hour");

// geo is home
_p(
  String.raw`(?:the\s+)?(?:event|transaction|payment)?\s*geo(?:graphy|graphic)?\s+` +
    String.raw`(?:is|was|equals|matches)\s+(?:the\s+)?(?:customer'?s?\s+)?home\s+` +
    String.raw`(?:geo(?:graphy|graphic)?|area|location|city)`,
  "txn.geo_is_home"
);
_p(
  String.raw`(?:the\s+)?(?:event|transaction)\s+(?:happened|takes?\s+place|is)\s+in\s+` +
    String.raw`(?:the\s+)?(?:customer'?s?\s+)?home\s+(?:geo(?:graphy|graphic)?|area|location|city)`,
  "txn.geo_is_home"
);
_p(
  String.raw`the\s+geo(?:graphy|graphic)?\s+(?:matches|is\s+the\s+same\s+as)\s+` +
    String.raw`(?:the\s+)?home\s+geo(?:graphy|graphic)?`,
  "txn.geo_is_home"
);
_p(
  String.raw`is\s+in\s+(?:the\s+)?(?:customer'?s?\s+)?home\s+` +
    String.raw`(?:geo(?:graphy|graphic)?|area|location|city)`,
  "txn.geo_is_home"
);
_p(String.raw`txn\.geo_is_home`, "txn.geo_is_home");

// amount pct of monthly avg
_p(
  String.raw`(?:the\s+)?(?:amount|payment)\s+as\s+a\s+percentage\s+of\s+(?:the\s+)?` +
    String.raw`(?:customer'?s?\s+)?(?:average|avg)\s+monthly\s+(?:outgoing\s+)?` +
    String.raw`(?:spend|outgoings?)?`,
  "txn.amount_pct_of_monthly_avg"
);
_p(
  String.raw`(?:the\s+)?(?:amount|payment)\s+as\s+a\s+percentage\s+of\s+(?:the\s+)?` +
    String.raw`(?:customer'?s?\s+)?(?:average|avg)[-\s]?monthly\s+out`,
  "txn.amount_pct_of_monthly_avg"
);
_p(
  String.raw`percentage\s+of\s+(?:the\s+)?(?:customer'?s?\s+)?(?:average|avg)\s+` +
    String.raw`monthly\s+(?:outgoing\s+)?(?:spend|outgoings?)`,
  "txn.amount_pct_of_monthly_avg"
);
_p(
  String.raw`txn\.amount_pct_of_monthly_avg`,
  "txn.amount_pct_of_monthly_avg"
);
_p(
  String.raw`amount\s+as\s+a\s+percentage\s+of\s+the\s+monthly\s+average`,
  "txn.amount_pct_of_monthly_avg"
);

// ---------------------------------------------------------------------------
// Event-field facts
// ---------------------------------------------------------------------------
_p(
  String.raw`the\s+amount\s+of\s+(?:the|this)\s+(?:payment|event|transaction)`,
  "event.amount"
);
_p(String.raw`the\s+(?:payment|transaction)\s+amount`, "event.amount");
_p(
  String.raw`the\s+amount\s+(?:of|for)\s+(?:the|this)\s+(?:payment|transaction|transfer)`,
  "event.amount"
);
_p(String.raw`event\.amount`, "event.amount");
_p(String.raw`\bthe\s+amount\b`, "event.amount");
_p(String.raw`\bamount\b`, "event.amount");

_p(String.raw`the\s+account\s+(?:id|identifier|number)`, "event.account_id");
_p(String.raw`event\.account_id`, "event.account_id");

_p(String.raw`the\s+customer'?s?\s+segment`, "event.customer.segment");
_p(String.raw`customer\.segment`, "event.customer.segment");
_p(String.raw`the\s+customer\s+segment`, "event.customer.segment");
_p(String.raw`\bsegment\b`, "event.customer.segment");

_p(String.raw`the\s+customer'?s?\s+age\s+band`, "event.customer.age_band");
_p(String.raw`customer\.age_band`, "event.customer.age_band");
_p(String.raw`the\s+age\s+band`, "event.customer.age_band");
_p(String.raw`\bage\s+band\b`, "event.customer.age_band");
_p(String.raw`\bage\s+group\b`, "event.customer.age_band");

_p(
  String.raw`the\s+customer'?s?\s+home\s+(?:geo|geography|area|location|city)`,
  "event.customer.home_geo"
);
_p(String.raw`customer\.home_geo`, "event.customer.home_geo");
_p(
  String.raw`the\s+home\s+(?:geo|geography|area|location|city)`,
  "event.customer.home_geo"
);

_p(
  String.raw`the\s+customer'?s?\s+account\s+age`,
  "event.customer.account_age_days"
);
_p(String.raw`customer\.account_age_days`, "event.customer.account_age_days");
_p(String.raw`account\s+age\s+in\s+days`, "event.customer.account_age_days");

_p(
  String.raw`the\s+customer'?s?\s+last\s+active\s+days`,
  "event.customer.last_active_days"
);
_p(
  String.raw`customer\.last_active_days`,
  "event.customer.last_active_days"
);
_p(
  String.raw`days\s+since\s+(?:the\s+customer\s+)?was\s+last\s+active`,
  "event.customer.last_active_days"
);
_p(
  String.raw`days\s+since\s+the\s+customer\s+was\s+last\s+active`,
  "event.customer.last_active_days"
);

_p(
  String.raw`the\s+customer'?s?\s+average\s+monthly\s+out(?:going)?`,
  "event.customer.avg_monthly_out"
);
_p(String.raw`customer\.avg_monthly_out`, "event.customer.avg_monthly_out");
_p(
  String.raw`the\s+average\s+monthly\s+(?:outgoing|spend|outgoings?)`,
  "event.customer.avg_monthly_out"
);

_p(String.raw`the\s+customer'?s?\s+id`, "event.customer.id");
_p(String.raw`customer\.id`, "event.customer.id");

_p(
  String.raw`the\s+(?:event|transaction)'?s?\s+geo(?:graphy|graphic)?`,
  "event.geo"
);
_p(String.raw`event\.geo`, "event.geo");
_p(String.raw`\bgeo\b`, "event.geo");

_p(String.raw`the\s+device\s+(?:id|identifier)`, "event.device_id");
_p(String.raw`event\.device_id`, "event.device_id");

_p(String.raw`the\s+payment\s+rail`, "event.rail");
_p(String.raw`event\.rail`, "event.rail");
_p(String.raw`\brail\b`, "event.rail");

_p(String.raw`the\s+(?:payment\s+)?memo`, "event.memo");
_p(String.raw`event\.memo`, "event.memo");
_p(String.raw`\bmemo\b`, "event.memo");

_p(
  String.raw`the\s+counterparty'?s?\s+account\s+(?:id|number|identifier)`,
  "event.counterparty.account_id"
);
_p(String.raw`counterparty\.account_id`, "event.counterparty.account_id");
_p(
  String.raw`the\s+payee'?s?\s+account\s+(?:id|number|identifier)`,
  "event.counterparty.account_id"
);

_p(String.raw`the\s+counterparty'?s?\s+bank`, "event.counterparty.bank");
_p(String.raw`counterparty\.bank`, "event.counterparty.bank");
_p(String.raw`the\s+payee'?s?\s+bank`, "event.counterparty.bank");

_p(String.raw`the\s+counterparty'?s?\s+name`, "event.counterparty.name");
_p(String.raw`counterparty\.name`, "event.counterparty.name");
_p(String.raw`the\s+payee'?s?\s+name`, "event.counterparty.name");

_p(String.raw`the\s+agent\s+(?:id|identifier|number)`, "event.agent_id");
_p(String.raw`event\.agent_id`, "event.agent_id");
_p(String.raw`the\s+agent`, "event.agent_id");

_p(String.raw`the\s+card\s+(?:id|identifier|number)`, "event.card_id");
_p(String.raw`event\.card_id`, "event.card_id");

_p(String.raw`the\s+merchant'?s?\s+category`, "event.merchant.category");
_p(String.raw`merchant\.category`, "event.merchant.category");
_p(String.raw`the\s+merchant\s+category`, "event.merchant.category");

_p(String.raw`the\s+merchant'?s?\s+country`, "event.merchant.country");
_p(String.raw`merchant\.country`, "event.merchant.country");

_p(String.raw`the\s+merchant'?s?\s+id`, "event.merchant.id");
_p(String.raw`merchant\.id`, "event.merchant.id");

_p(String.raw`the\s+entry\s+mode`, "event.entry_mode");
_p(String.raw`event\.entry_mode`, "event.entry_mode");
_p(String.raw`the\s+card\s+entry\s+mode`, "event.entry_mode");

_p(String.raw`the\s+biller\s+category`, "event.biller_category");
_p(String.raw`event\.biller_category`, "event.biller_category");

_p(String.raw`the\s+source\s+country`, "event.source_country");
_p(String.raw`event\.source_country`, "event.source_country");

_p(String.raw`the\s+source`, "event.source");
_p(String.raw`event\.source`, "event.source");

_p(String.raw`the\s+login\s+(?:was\s+)?success(?:ful)?`, "event.success");
_p(String.raw`event\.success`, "event.success");
_p(String.raw`the\s+login\s+succeeded`, "event.success");

_p(String.raw`the\s+old\s+device`, "event.old_device_id");
_p(String.raw`event\.old_device_id`, "event.old_device_id");

_p(String.raw`the\s+new\s+device`, "event.new_device_id");
_p(String.raw`event\.new_device_id`, "event.new_device_id");

_p(String.raw`the\s+password\s+reset\s+method`, "event.method");
_p(String.raw`event\.method`, "event.method");
_p(String.raw`the\s+reset\s+method`, "event.method");

_p(
  String.raw`the\s+beneficiary'?s?\s+account\s+(?:id|number)`,
  "event.beneficiary.account_id"
);
_p(String.raw`beneficiary\.account_id`, "event.beneficiary.account_id");

_p(String.raw`the\s+beneficiary'?s?\s+bank`, "event.beneficiary.bank");
_p(String.raw`beneficiary\.bank`, "event.beneficiary.bank");

_p(String.raw`the\s+beneficiary'?s?\s+name`, "event.beneficiary.name");
_p(String.raw`beneficiary\.name`, "event.beneficiary.name");

_p(String.raw`the\s+referenced\s+(?:event\s+)?sequence`, "event.ref_seq");
_p(String.raw`event\.ref_seq`, "event.ref_seq");

_p(String.raw`the\s+(?:analyst'?s?\s+)?verdict`, "event.verdict");
_p(String.raw`event\.verdict`, "event.verdict");

_p(String.raw`the\s+event\s+type`, "event.type");
_p(String.raw`event\.type`, "event.type");

// ---------------------------------------------------------------------------
// Features: time-since family
// ---------------------------------------------------------------------------
const _AGO =
  String.raw`(?:the\s+customer'?s?\s+)?` +
  String.raw`(?:latest\s+|most\s+recent\s+|last\s+)?` +
  String.raw`(?:SIM\s+(?:swap|was\s+swapped)|device\s+(?:change|was\s+changed)|` +
  String.raw`password\s+(?:reset|was\s+reset)|login\s+failed|failed\s+login|` +
  String.raw`successful\s+login|logged\s+in\s+successfully|` +
  String.raw`outgoing\s+payment\s+(?:was\s+)?made|money\s+was\s+sent\s+out|` +
  String.raw`an\s+outgoing\s+payment\s+was\s+made)` +
  String.raw`(?:\s+was)?`;

_p(
  String.raw`(?:the\s+)?customer'?s?\s+${_AGO}\s+\d+\s*minutes?\s+ago`,
  "__MINS_SINCE_AGO__"
);
_p(String.raw`the\s+${_AGO}\s+\d+\s*minutes?\s+ago`, "__MINS_SINCE_AGO__");
_p(String.raw`${_AGO}\s+\d+\s*minutes?\s+ago`, "__MINS_SINCE_AGO__");

_p(
  String.raw`minutes\s+since\s+(?:the\s+customer'?s?\s+)?(?:latest\s+|most\s+recent\s+|` +
    String.raw`last\s+)*SIM\s+swap`,
  "f.mins_since_sim_swap"
);
_p(
  String.raw`minutes\s+since\s+(?:a|an|the)?\s*SIM\s+swap`,
  "f.mins_since_sim_swap"
);
_p(String.raw`f\.mins_since_sim_swap`, "f.mins_since_sim_swap");

_p(
  String.raw`minutes\s+since\s+(?:the\s+customer'?s?\s+)?(?:latest\s+|most\s+recent\s+|` +
    String.raw`last\s+)*device\s+change`,
  "f.mins_since_device_change"
);
_p(String.raw`f\.mins_since_device_change`, "f.mins_since_device_change");

_p(
  String.raw`minutes\s+since\s+(?:the\s+customer'?s?\s+)?(?:latest\s+|most\s+recent\s+|` +
    String.raw`last\s+)*failed\s+login`,
  "f.mins_since_fail"
);
_p(
  String.raw`minutes\s+since\s+(?:the\s+customer'?s?\s+)?(?:latest\s+|most\s+recent\s+|` +
    String.raw`last\s+)*login\s+failure`,
  "f.mins_since_fail"
);
_p(String.raw`f\.mins_since_fail`, "f.mins_since_fail");

_p(
  String.raw`minutes\s+since\s+(?:the\s+customer'?s?\s+)?(?:latest\s+|most\s+recent\s+|` +
    String.raw`last\s+)*successful\s+login`,
  "f.mins_since_login"
);
_p(String.raw`f\.mins_since_login`, "f.mins_since_login");

_p(
  String.raw`minutes\s+since\s+(?:the\s+)?(?:latest\s+|most\s+recent\s+|last\s+)*` +
    String.raw`outgoing\s+(?:payment|transaction)`,
  "f.mins_since_out"
);
_p(String.raw`f\.mins_since_out`, "f.mins_since_out");

_p(
  String.raw`minutes\s+since\s+(?:the\s+customer'?s?\s+)?(?:latest\s+|most\s+recent\s+|` +
    String.raw`last\s+)*password\s+reset`,
  "f.mins_since_reset"
);
_p(String.raw`f\.mins_since_reset`, "f.mins_since_reset");

// new_device
_p(
  String.raw`the\s+new\s+device\s+id\s+(?:from|of)\s+(?:the\s+)?(?:latest|most\s+recent|last)` +
    String.raw`\s+device\s+change`,
  "f.new_device"
);
_p(
  String.raw`(?:the\s+)?(?:customer'?s?\s+)?(?:latest|most\s+recent|last)\s+device\s+change` +
    String.raw`'?s?\s+new\s+device\s+id`,
  "f.new_device"
);
_p(String.raw`f\.new_device`, "f.new_device");

// last_reset_method
_p(
  String.raw`(?:the\s+)?(?:customer'?s?\s+)?(?:latest|most\s+recent|last)\s+password\s+reset` +
    String.raw`(?:\s+method)?`,
  "f.last_reset_method"
);
_p(
  String.raw`method\s+of\s+(?:the\s+)?(?:latest|most\s+recent|last)\s+password\s+reset`,
  "f.last_reset_method"
);
_p(String.raw`f\.last_reset_method`, "f.last_reset_method");

// last memos
_p(
  String.raw`memo\s+of\s+(?:the\s+)?(?:latest|most\s+recent|last)\s+transfer\b`,
  "f.last_memo"
);
_p(
  String.raw`(?:the\s+)?(?:latest|most\s+recent|last)\s+transfer'?s?\s+memo`,
  "f.last_memo"
);
_p(String.raw`f\.last_memo`, "f.last_memo");

_p(
  String.raw`memo\s+of\s+(?:the\s+)?(?:latest|most\s+recent|last)\s+outgoing\s+payment`,
  "f.last_out_memo"
);
_p(
  String.raw`memo\s+of\s+(?:the\s+)?(?:latest|most\s+recent|last)\s+MFS\s+cash[-\s]?out`,
  "f.last_out_memo"
);
_p(String.raw`f\.last_out_memo`, "f.last_out_memo");

// ---------------------------------------------------------------------------
// Features: failed logins
// ---------------------------------------------------------------------------
_p(
  String.raw`failed\s+to\s+log\s+in\s+(\d+)\s+or\s+more\s+times\s+in\s+the\s+` +
    String.raw`(\d+)\s+minutes?\s+before`,
  "__FAILED_LOGINS_CV__"
);
_p(
  String.raw`failed\s+(?:log[-\s]?ins?|login\s+attempts?)\s+(\d+)\s+or\s+more\s+times\s+` +
    String.raw`in\s+the\s+(\d+)\s+minutes?\s+before`,
  "__FAILED_LOGINS_CV__"
);
_p(
  String.raw`failed\s+(?:log[-\s]?ins?|login\s+attempts?)\s+in\s+the\s+(\d+)\s+` +
    String.raw`minutes?\s+before`,
  "__FAILED_LOGINS_NV__"
);
_p(
  String.raw`(?:number\s+of\s+)?(?:failed|unsuccessful)\s+(?:log[-\s]?ins?|login\s+attempts?)` +
    String.raw`\s+(?:in\s+the\s+)?(\d+)\s+minutes`,
  "__FAILED_LOGINS_NV__"
);
_p(
  String.raw`(?:number\s+of\s+)?(?:failed|unsuccessful)\s+(?:log[-\s]?ins?|login\s+attempts?)` +
    String.raw`\s+for\s+(?:the\s+)?same\s+customer\s+in\s+the\s+(\d+)\s+minutes`,
  "__FAILED_LOGINS_NV__"
);
_p(String.raw`f\.failed_logins_(\d+)m`, "__FAILED_LOGINS_NV__");
_p(String.raw`f\.failed_25m`, "__FAILED_LOGINS_NV__");

// ---------------------------------------------------------------------------
// Features: device fan-in
// ---------------------------------------------------------------------------
_p(
  String.raw`(?:number\s+of\s+)?distinct\s+customers?\s+(?:who\s+)?` +
    String.raw`(?:have\s+|has\s+|who\s+)?(?:used|logged\s+in\s+with|from)\s+` +
    String.raw`(?:the\s+)?same\s+device`,
  "f.dev_people_60m"
);
_p(
  String.raw`different\s+customers?\s+(?:on|from|using)\s+(?:the\s+)?same\s+device`,
  "f.dev_people_60m"
);
_p(String.raw`f\.dev_people_60m`, "f.dev_people_60m");

_p(
  String.raw`number\s+of\s+distinct\s+devices?\s+(?:used\s+)?(?:in\s+)?` +
    String.raw`(?:by\s+)?(?:the\s+)?(?:same\s+)?customer`,
  "f.devices_60m"
);
_p(
  String.raw`distinct\s+devices?\s+(?:the\s+)?customer\s+(?:has\s+)?(?:used|logged\s+in\s+from)`,
  "f.devices_60m"
);
_p(String.raw`f\.devices_60m`, "f.devices_60m");

_p(
  String.raw`(?:number\s+of\s+)?failed\s+log[-\s]?ins?\s+(?:on|from)\s+(?:the\s+)?same\s+device`,
  "f.dev_fail_30m"
);
_p(String.raw`f\.dev_fail_30m`, "f.dev_fail_30m");

_p(
  String.raw`(?:number\s+of\s+)?outgoing\s+payments?\s+(?:of\s+)?\d+\s*Taka\s+or\s+more\s+` +
    String.raw`(?:and\s+)?(?:from|on)\s+(?:the\s+)?same\s+device`,
  "f.dev_big_60m"
);
_p(String.raw`f\.dev_big_60m`, "f.dev_big_60m");

// ---------------------------------------------------------------------------
// Features: card family
// ---------------------------------------------------------------------------
_p(
  String.raw`(?:number\s+of\s+)?(?:small\s+)?card\s+transactions?\s+(?:of\s+)?` +
    String.raw`\d+\s*Taka\s+or\s+less\s+(?:on|from)\s+(?:the\s+)?same\s+card`,
  "__SMALL_CARD__"
);
_p(String.raw`f\.small_card_10m`, "f.small_card_10m");

_p(
  String.raw`(?:number\s+of\s+)?card\s+transactions?\s+(?:on|from)\s+(?:the\s+)?same\s+card`,
  "__CARD_COUNT__"
);
_p(String.raw`f\.card_30m`, "__CARD_COUNT__");
_p(String.raw`f\.card_cnt_5m`, "__CARD_COUNT__");
_p(String.raw`f\.card_count_10m`, "__CARD_COUNT__");
_p(String.raw`f\.card_txn_15m`, "__CARD_COUNT__");

_p(
  String.raw`largest\s+(?:card\s+)?(?:payment|transaction|amount)\s+on\s+(?:the\s+)?same\s+card`,
  "__CARD_MAX__"
);
_p(
  String.raw`(?:highest|maximum|largest)\s+card\s+(?:payment|transaction|amount)\s+` +
    String.raw`(?:on|from)\s+(?:the\s+)?same\s+card`,
  "__CARD_MAX__"
);
_p(String.raw`f\.card_max_120m`, "__CARD_MAX__");
_p(String.raw`f\.card_max_30m`, "__CARD_MAX__");

// ---------------------------------------------------------------------------
// Features: cash-out family
// ---------------------------------------------------------------------------
_p(
  String.raw`distinct\s+agents?\s+(?:used\s+)?(?:for|from)\s+MFS\s+cash[-\s]?outs?\s+` +
    String.raw`(?:from\s+)?(?:the\s+)?same\s+account`,
  "f.agents_90m"
);
_p(String.raw`f\.agents_90m`, "f.agents_90m");

_p(
  String.raw`number\s+of\s+MFS\s+cash[-\s]?outs?\s+(?:from\s+)?(?:the\s+)?same\s+account`,
  "__CASH_COUNT__"
);
_p(
  String.raw`number\s+of\s+MFS\s+cash[-\s]?outs?\s+by\s+(?:the\s+)?same\s+customer`,
  "__CASH_COUNT_CUSTOMER__"
);
_p(
  String.raw`number\s+of\s+MFS\s+cash[-\s]?outs?\s+(?:made\s+)?by\s+(?:the\s+)?` +
    String.raw`same\s+customer`,
  "__CASH_COUNT_CUSTOMER__"
);
_p(
  String.raw`MFS\s+cash[-\s]?outs?\s+by\s+(?:the\s+)?same\s+customer`,
  "__CASH_COUNT_CUSTOMER__"
);
_p(String.raw`f\.cashouts_10m`, "__CASH_COUNT__");
_p(String.raw`f\.cash_count_60m`, "__CASH_COUNT_CUSTOMER__");

_p(
  String.raw`(?:largest|highest|maximum)\s+MFS\s+cash[-\s]?out\s+(?:amount\s+)?` +
    String.raw`(?:from\s+)?(?:the\s+)?same\s+account`,
  "__CASH_MAX__"
);
_p(String.raw`f\.cash_max_45m`, "__CASH_MAX__");

// ---------------------------------------------------------------------------
// Features: bill pay
// ---------------------------------------------------------------------------
_p(
  String.raw`number\s+of\s+bill\s+payments?\s+(?:from\s+)?(?:the\s+)?same\s+account`,
  "f.bills_20m"
);
_p(String.raw`f\.bills_20m`, "f.bills_20m");

// ---------------------------------------------------------------------------
// Features: customer amount
// ---------------------------------------------------------------------------
_p(
  String.raw`(?:total\s+)?amount\s+(?:of\s+)?(?:transfers\s+and\s+log[-\s]?ins?|` +
    String.raw`transfers?\s+or\s+log[-\s]?ins?)\s+(?:for|from)\s+(?:the\s+)?same\s+customer`,
  "f.cust_amt_60m"
);
_p(
  String.raw`(?:total\s+)?amount\s+(?:of\s+)?(?:transfers\s+and\s+log[-\s]?ins?|` +
    String.raw`transfers?\s+or\s+log[-\s]?ins?)\s+(?:for|from)\s+(?:the\s+)?same\s+customer` +
    String.raw`[^.]*?\b\d+\s*minutes?\s+before`,
  "f.cust_amt_60m"
);
_p(String.raw`f\.cust_amt_60m`, "f.cust_amt_60m");

_p(
  String.raw`(?:largest|highest|maximum)\s+transfer\s+(?:amount\s+)?` +
    String.raw`(?:from\s+)?(?:the\s+)?same\s+account`,
  "__TR_MAX__"
);
_p(
  String.raw`(?:largest|highest|maximum)\s+transfer\s+amount\s+from\s+(?:the\s+)?` +
    String.raw`same\s+account`,
  "__TR_MAX__"
);
_p(String.raw`f\.tr_max_60m`, "__TR_MAX__");

// ---------------------------------------------------------------------------
// Features: counterparty fan-in
// ---------------------------------------------------------------------------
_p(
  String.raw`distinct\s+(?:senders?|sending\s+accounts?)\s+(?:that\s+)?(?:have\s+)?` +
    String.raw`(?:sent|paid)\s+(?:money\s+)?to\s+(?:the\s+)?same\s+payee`,
  "__CP_SENDERS__"
);
_p(String.raw`f\.cp_senders_30m`, "__CP_SENDERS__");
_p(String.raw`f\.senders_15m`, "__CP_SENDERS__");
_p(String.raw`f\.senders_to_cp_60m`, "__CP_SENDERS__");

_p(
  String.raw`number\s+of\s+distinct\s+payers?\s+(?:that\s+)?(?:have\s+)?(?:paid|sent)\s+` +
    String.raw`(?:money\s+)?(?:to\s+)?(?:the\s+)?same\s+payee`,
  "f.payers_60m"
);
_p(
  String.raw`distinct\s+payers?\s+(?:that\s+)?(?:have\s+)?(?:paid|sent)\s+(?:money\s+)?` +
    String.raw`(?:to\s+)?(?:the\s+)?same\s+payee`,
  "f.payers_60m"
);
_p(String.raw`f\.payers_60m`, "f.payers_60m");

// ---------------------------------------------------------------------------
// Features: new-counterparty outgoing sum
// ---------------------------------------------------------------------------
_p(
  String.raw`(?:total\s+)?amount\s+of\s+(?:earlier\s+)?transfers?\s+to\s+` +
    String.raw`(?:payees?\s+)?(?:they|the\s+customer)\s+(?:have\s+)?never\s+paid\s+before\s+` +
    String.raw`(?:in\s+the\s+)?\d+\s+minutes`,
  "__OUT_NEW_SUM__"
);
_p(String.raw`f\.out_new_sum_90m`, "__OUT_NEW_SUM__");

// ---------------------------------------------------------------------------
// Features: outgoing counts/sums — resolved by window number
// ---------------------------------------------------------------------------
_p(
  String.raw`(?:number\s+of\s+)?(?:total\s+)?outgoing\s+payments?[^.]*?` +
    String.raw`\b(\d+)\s*minutes?\s+before`,
  "__OUT_COUNT__"
);
_p(
  String.raw`(?:number\s+of\s+)?(?:total\s+)?outgoing\s+transactions?[^.]*?` +
    String.raw`\b(\d+)\s*minutes?\s+before`,
  "__OUT_COUNT__"
);
_p(String.raw`f\.out_count_(\d+)m`, "__OUT_COUNT__");
_p(String.raw`f\.out_cnt_60m`, "__OUT_COUNT__");

_p(
  String.raw`(?:the\s+)?(?:total\s+)?(?:amount|sum)\s+of\s+(?:the\s+)?(?:outgoing\s+)?` +
    String.raw`(?:payments?|transactions?)[^.]*?\b(\d+)\s*minutes?\s+before`,
  "__OUT_SUM__"
);
_p(
  String.raw`(?:the\s+)?(?:total\s+)?(?:amount|sum)\s+(?:of\s+)?(?:money\s+)?` +
    String.raw`(?:sent|paid)\s+out[^.]*?\b(\d+)\s*minutes?\s+before`,
  "__OUT_SUM__"
);
_p(String.raw`f\.out_sum_(\d+)m`, "__OUT_SUM__");
_p(String.raw`f\.out_sum_30m_inc`, "__OUT_SUM_INC__");
_p(
  String.raw`(?:the\s+)?(?:total\s+)?(?:amount|sum)\s+of\s+(?:the\s+)?(?:outgoing\s+)?` +
    String.raw`(?:payments?|transactions?)[^.]*?\b(\d+)\s*minutes?\s+before[^.]*?` +
    String.raw`(?:including|and\s+including|counting)\s+this\s+one`,
  "__OUT_SUM_INC__"
);

// ---------------------------------------------------------------------------
// Compile the pattern list, longest pattern string first so specific wins.
// ---------------------------------------------------------------------------
const _COMPILED = FACT_PATTERNS.map(([pat, fact]) => ({
  pat,
  rx: new RegExp(pat, "ig"),
  fact,
})).sort((a, b) => b.pat.length - a.pat.length);

/**
 * Scan `text` for known fact phrases.
 *
 * Returns `{ matches, leftover }` where `matches` is an array of
 * `[start, end, fact, groups]` tuples sorted by `start`, and `leftover`
 * is `text` with matched spans blanked out as spaces.
 * @param {string} text
 */
export function findFacts(text) {
  const taken = new Array(text.length).fill(false);
  const matches = [];

  for (const { rx, fact } of _COMPILED) {
    rx.lastIndex = 0;
    for (const m of text.matchAll(rx)) {
      const s = m.index;
      const e = s + m[0].length;
      let overlaps = false;
      for (let i = s; i < e; i++) {
        if (taken[i]) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) continue;
      for (let i = s; i < e; i++) {
        taken[i] = true;
      }
      const groups = m.slice(1).map((g) => (g === undefined ? null : g));
      matches.push([s, e, fact, groups]);
    }
  }

  matches.sort((a, b) => a[0] - b[0]);
  const leftover = text.split("");
  for (const [s, e] of matches) {
    for (let i = s; i < e; i++) {
      leftover[i] = " ";
    }
  }
  return { matches, leftover: leftover.join("") };
}
