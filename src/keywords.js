/**
 * Keyword tables and phrase constants for the Night Watch rule language.
 *
 * The rule language speaks a fixed English dialect. Everything here is data:
 * the parser in `compiler.js` matches against these tables and nothing else.
 */

export const CUSTOMER_FIELDS = {
  id: "event.customer.id",
  segment: "event.customer.segment",
  age_band: "event.customer.age_band",
  account_age_days: "event.customer.account_age_days",
  last_active_days: "event.customer.last_active_days",
  avg_monthly_out: "event.customer.avg_monthly_out",
  home_geo: "event.customer.home_geo",
};

export const COUNTERPARTY_FIELDS = {
  account_id: "event.counterparty.account_id",
  bank: "event.counterparty.bank",
  name: "event.counterparty.name",
  first_seen: "event.counterparty.first_seen",
};

export const MERCHANT_FIELDS = {
  id: "event.merchant.id",
  category: "event.merchant.category",
  country: "event.merchant.country",
};

export const BENEFICIARY_FIELDS = {
  account_id: "event.beneficiary.account_id",
  bank: "event.beneficiary.bank",
  name: "event.beneficiary.name",
};

export const FLAT_EVENT_FIELDS = {
  type: "event.type",
  amount: "event.amount",
  account_id: "event.account_id",
  geo: "event.geo",
  device_id: "event.device_id",
  rail: "event.rail",
  memo: "event.memo",
  agent_id: "event.agent_id",
  card_id: "event.card_id",
  entry_mode: "event.entry_mode",
  biller_category: "event.biller_category",
  source: "event.source",
  source_country: "event.source_country",
  success: "event.success",
  old_device_id: "event.old_device_id",
  new_device_id: "event.new_device_id",
  method: "event.method",
  ref_seq: "event.ref_seq",
  verdict: "event.verdict",
};

export const EVENT_FACTS = new Set([
  ...Object.values(FLAT_EVENT_FIELDS),
  ...Object.values(CUSTOMER_FIELDS),
  ...Object.values(COUNTERPARTY_FIELDS),
  ...Object.values(MERCHANT_FIELDS),
  ...Object.values(BENEFICIARY_FIELDS),
]);

export const BUILTIN_FACTS = new Set([
  "account.balance",
  "txn.hour",
  "txn.geo_is_home",
  "txn.amount_pct_of_monthly_avg",
  "counterparty.is_new",
  "counterparty.first_seen_days",
  "counterparty.confirmed_fraud",
  "counterparty.mins_since_beneficiary_add",
]);

export const FEATURES = {
  // ---- MFS cash-out ----
  "f.agents_90m": {
    kind: "distinct",
    types: ["MFS_CASHOUT"],
    key: "account",
    value_field: "agent_id",
    window: 90,
    cur: true,
  },
  "f.cash_count_60m": {
    kind: "count",
    types: ["MFS_CASHOUT"],
    key: "customer",
    window: 60,
    cur: false,
  },
  "f.cash_max_45m": {
    kind: "max",
    types: ["MFS_CASHOUT"],
    key: "account",
    window: 45,
    cur: false,
  },
  "f.cashouts_10m": {
    kind: "count",
    types: ["MFS_CASHOUT"],
    key: "account",
    window: 10,
    cur: false,
  },
  // ---- Bill pay ----
  "f.bills_20m": {
    kind: "count",
    types: ["BILL_PAY"],
    key: "account",
    window: 20,
    cur: false,
  },
  // ---- Card ----
  "f.card_30m": {
    kind: "count",
    types: ["CARD_TXN"],
    key: "card",
    window: 30,
    cur: false,
  },
  "f.card_cnt_5m": {
    kind: "count",
    types: ["CARD_TXN"],
    key: "card",
    window: 5,
    cur: false,
  },
  "f.card_count_10m": {
    kind: "count",
    types: ["CARD_TXN"],
    key: "card",
    window: 10,
    cur: false,
  },
  "f.card_txn_15m": {
    kind: "count",
    types: ["CARD_TXN"],
    key: "card",
    window: 15,
    cur: false,
  },
  "f.card_max_120m": {
    kind: "max",
    types: ["CARD_TXN"],
    key: "card",
    window: 120,
    cur: true,
  },
  "f.card_max_30m": {
    kind: "max",
    types: ["CARD_TXN"],
    key: "card",
    window: 30,
    cur: false,
  },
  "f.small_card_10m": {
    kind: "count",
    types: ["CARD_TXN"],
    key: "card",
    window: 10,
    cur: false,
    amount_max: 100,
  },
  // ---- Counterparty / payee fan-in ----
  "f.cp_senders_30m": {
    kind: "distinct",
    types: ["TRANSFER"],
    key: "payee",
    value_field: "account_id",
    window: 30,
    cur: true,
  },
  "f.payers_60m": {
    kind: "distinct",
    types: ["TRANSFER"],
    key: "payee",
    value_field: "account_id",
    window: 60,
    cur: false,
  },
  "f.senders_15m": {
    kind: "distinct",
    types: ["TRANSFER"],
    key: "payee",
    value_field: "account_id",
    window: 15,
    cur: true,
  },
  "f.senders_to_cp_60m": {
    kind: "distinct",
    types: ["TRANSFER"],
    key: "payee",
    value_field: "account_id",
    window: 60,
    cur: true,
  },
  // ---- Customer level ----
  "f.cust_amt_60m": {
    kind: "sum",
    types: ["TRANSFER", "LOGIN"],
    key: "customer",
    window: 60,
    cur: false,
  },
  "f.devices_60m": {
    kind: "distinct",
    types: ["LOGIN"],
    key: "customer",
    value_field: "device_id",
    window: 60,
    cur: false,
  },
  "f.failed_25m": {
    kind: "count",
    types: ["LOGIN"],
    key: "customer",
    window: 25,
    cur: false,
    success: false,
  },
  "f.failed_logins_20m": {
    kind: "count",
    types: ["LOGIN"],
    key: "customer",
    window: 20,
    cur: false,
    success: false,
  },
  "f.failed_logins_30m": {
    kind: "count",
    types: ["LOGIN"],
    key: "customer",
    window: 30,
    cur: false,
    success: false,
  },
  "f.failed_logins_45m": {
    kind: "count",
    types: ["LOGIN"],
    key: "customer",
    window: 45,
    cur: false,
    success: false,
  },
  "f.failed_logins_60m": {
    kind: "count",
    types: ["LOGIN"],
    key: "customer",
    window: 60,
    cur: false,
    success: false,
  },
  // ---- Device level ----
  "f.dev_big_60m": {
    kind: "count",
    types: ["TRANSFER", "MFS_CASHOUT"],
    key: "device",
    window: 60,
    cur: false,
    amount_min: 10000,
  },
  "f.dev_fail_30m": {
    kind: "count",
    types: ["LOGIN"],
    key: "device",
    window: 30,
    cur: false,
    success: false,
  },
  "f.dev_people_60m": {
    kind: "distinct",
    types: ["LOGIN", "TRANSFER"],
    key: "device",
    value_field: "customer_id",
    window: 60,
    cur: false,
  },
  // ---- Memos ----
  "f.last_memo": {
    kind: "latest",
    types: ["TRANSFER"],
    key: "account",
    window: null,
    cur: false,
    value_field: "memo",
  },
  "f.last_out_memo": {
    kind: "latest",
    types: ["TRANSFER", "MFS_CASHOUT"],
    key: "account",
    window: null,
    cur: false,
    value_field: "memo",
  },
  // ---- Time-since features ----
  "f.last_reset_method": {
    kind: "latest",
    types: ["PASSWORD_RESET"],
    key: "customer",
    window: null,
    cur: false,
    value_field: "method",
  },
  "f.new_device": {
    kind: "latest",
    types: ["DEVICE_CHANGE"],
    key: "customer",
    window: null,
    cur: false,
    value_field: "new_device_id",
  },
  "f.mins_since_device_change": {
    kind: "mins_since",
    types: ["DEVICE_CHANGE"],
    key: "customer",
    window: null,
    cur: false,
  },
  "f.mins_since_fail": {
    kind: "mins_since",
    types: ["LOGIN"],
    key: "customer",
    window: null,
    cur: false,
    success: false,
  },
  "f.mins_since_login": {
    kind: "mins_since",
    types: ["LOGIN"],
    key: "customer",
    window: null,
    cur: false,
    success: true,
  },
  "f.mins_since_out": {
    kind: "mins_since",
    types: ["OUT"],
    key: "account",
    window: null,
    cur: false,
  },
  "f.mins_since_reset": {
    kind: "mins_since",
    types: ["PASSWORD_RESET"],
    key: "customer",
    window: null,
    cur: false,
  },
  "f.mins_since_sim_swap": {
    kind: "mins_since",
    types: ["SIM_SWAP"],
    key: "customer",
    window: null,
    cur: false,
  },
  // ---- Outgoing totals ----
  "f.out_cnt_60m": {
    kind: "count",
    types: ["OUT"],
    key: "account",
    window: 60,
    cur: false,
  },
  "f.out_count_10m": {
    kind: "count",
    types: ["OUT"],
    key: "account",
    window: 10,
    cur: false,
  },
  "f.out_count_15m": {
    kind: "count",
    types: ["OUT"],
    key: "account",
    window: 15,
    cur: false,
  },
  "f.out_count_20m": {
    kind: "count",
    types: ["OUT"],
    key: "account",
    window: 20,
    cur: false,
  },
  "f.out_count_25m": {
    kind: "count",
    types: ["OUT"],
    key: "account",
    window: 25,
    cur: false,
  },
  "f.out_count_30m": {
    kind: "count",
    types: ["OUT"],
    key: "account",
    window: 30,
    cur: false,
  },
  "f.out_new_sum_90m": {
    kind: "sum",
    types: ["TRANSFER"],
    key: "account",
    window: 90,
    cur: false,
    require_new_counterparty: true,
  },
  "f.out_sum_15m": {
    kind: "sum",
    types: ["OUT"],
    key: "account",
    window: 15,
    cur: false,
  },
  "f.out_sum_30m": {
    kind: "sum",
    types: ["OUT"],
    key: "account",
    window: 30,
    cur: false,
  },
  "f.out_sum_60m": {
    kind: "sum",
    types: ["OUT"],
    key: "account",
    window: 60,
    cur: false,
  },
  "f.out_sum_90m": {
    kind: "sum",
    types: ["OUT"],
    key: "account",
    window: 90,
    cur: false,
  },
  "f.out_sum_30m_inc": {
    kind: "sum",
    types: ["OUT"],
    key: "account",
    window: 30,
    cur: true,
  },
  "f.tr_max_60m": {
    kind: "max",
    types: ["TRANSFER"],
    key: "account",
    window: 60,
    cur: false,
  },
};

export const FEATURE_BY_NAME = FEATURES;

export const ALL_FACTS = new Set([
  ...EVENT_FACTS,
  ...BUILTIN_FACTS,
  ...Object.keys(FEATURES),
]);

export const BOOLEAN_FACTS = new Set([
  "txn.geo_is_home",
  "counterparty.is_new",
  "counterparty.confirmed_fraud",
  "event.success",
]);

export const DECISIONS = ["APPROVE", "HOLD", "DECLINE"];

export const FRAUD_REASONS = [
  "ACCOUNT_TAKEOVER",
  "MULE_ACTIVITY",
  "SOCIAL_ENGINEERING_SCAM",
  "CARD_TESTING",
  "DORMANT_REACTIVATION",
  "NONE",
];

export const DECISION_SEVERITY = { APPROVE: 0, HOLD: 1, DECLINE: 2 };

export const EVENT_TYPES = new Set([
  "SESSION_START",
  "SESSION_END",
  "RULES_UPDATE",
  "LOGIN",
  "SIM_SWAP",
  "DEVICE_CHANGE",
  "PASSWORD_RESET",
  "BENEFICIARY_ADD",
  "TRANSFER",
  "MFS_CASHOUT",
  "CARD_TXN",
  "BILL_PAY",
  "SALARY_CREDIT",
  "REMITTANCE_IN",
  "ANALYST_VERDICT",
]);

export const MONEY_OUT_TYPES = new Set([
  "TRANSFER",
  "MFS_CASHOUT",
  "CARD_TXN",
  "BILL_PAY",
]);

export const MONEY_IN_TYPES = new Set(["SALARY_CREDIT", "REMITTANCE_IN"]);

export const MONEY_TYPES = new Set([...MONEY_OUT_TYPES, ...MONEY_IN_TYPES]);
export const OUT_TYPES = MONEY_OUT_TYPES;

export const RAILS = new Set(["NPSB", "BEFTN", "RTGS", "INTERNAL"]);
export const ENTRY_MODES = new Set(["ONLINE", "POS"]);
export const SEGMENTS = new Set([
  "STUDENT",
  "SALARIED",
  "BUSINESS",
  "ELDERLY",
  "EXPAT_FAMILY",
  "GENERAL",
]);
export const AGE_BANDS = new Set(["18-25", "26-35", "36-45", "46-59", "60+"]);
export const VERDICTS = new Set(["FRAUD", "LEGIT"]);
