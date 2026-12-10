/**
 * Compile a rule's English `text` into the structured condition form.
 *
 * Pipeline:
 * 1. `extractOutcome`  -> decision / reason / freeze / stop, and the
 *    condition text with the outcome clause removed.
 * 2. `parseCondition`  -> boolean AST over leaf comparisons.
 * 3. Leaf parsing matches fact phrases (from `phrases.js`) and operators
 *    (from `_OP_RX`), then extracts the compared value.
 */

import { BOOLEAN_FACTS } from "./keywords.js";
import { findFacts } from "./phrases.js";

export const MAX_RULE_TEXT_LENGTH = 16384;
export const MAX_RULES_COUNT = 500;
export const MAX_AST_DEPTH = 64;

export class CompilationError extends Error {
  constructor(message) {
    super(message);
    this.name = "CompilationError";
  }
}

function stripChars(text, chars) {
  let start = 0;
  let end = text.length;
  while (start < end && chars.includes(text[start])) start++;
  while (end > start && chars.includes(text[end - 1])) end--;
  return text.slice(start, end);
}

function splitFirst(text, rx) {
  const flags = rx.flags.replace("g", "");
  const r = new RegExp(rx.source, flags);
  const m = r.exec(text);
  if (!m) return [text];
  return [text.slice(0, m.index), text.slice(m.index + m[0].length)];
}

// ---------------------------------------------------------------------------
// Outcome
// ---------------------------------------------------------------------------

const _DECISION_PHRASES = [
  [String.raw`\bdecline\s+it\b`, "DECLINE"],
  [
    String.raw`\bdecline\s+the\s+(?:payment|transaction|event)\b`,
    "DECLINE",
  ],
  [
    String.raw`\bhold\s+it\s*(?:\(\s*for\s+the\s+analysts\s*\))?`,
    "HOLD",
  ],
  [String.raw`\bhold\s+it\s+for\s+the\s+analysts`, "HOLD"],
  [String.raw`\bapprove\s+it\b`, "APPROVE"],
  [
    String.raw`\bapprove\s+the\s+(?:payment|transaction|event)\b`,
    "APPROVE",
  ],
];

const _REASON_PHRASES = [
  [String.raw`as\s+an?\s+account\s+takeover`, "ACCOUNT_TAKEOVER"],
  [String.raw`as\s+mule\s+activity`, "MULE_ACTIVITY"],
  [
    String.raw`as\s+a\s+social\s+engineering\s+scam`,
    "SOCIAL_ENGINEERING_SCAM",
  ],
  [String.raw`as\s+card\s+testing`, "CARD_TESTING"],
  [String.raw`as\s+a?\s+dormant\s+reactivation`, "DORMANT_REACTIVATION"],
  [String.raw`with\s+no\s+fraud\s+reason`, "NONE"],
];

const _STOP_PHRASES = [
  [
    String.raw`(?:and|,)?\s*(?:once\s+that\s+matches,?\s*)?don'?t\s+check\s+any\s+further\s+rules`,
    true,
  ],
  [
    String.raw`(?:and|,)?\s*(?:once\s+that\s+matches,?\s*)?do\s+not\s+check\s+any\s+further\s+rules`,
    true,
  ],
  [
    String.raw`(?:and|,)?\s*(?:once\s+that\s+matches,?\s*)?stop\s+checking\s+(?:the\s+rest\s+of\s+)?(?:the\s+)?rules`,
    true,
  ],
  [
    String.raw`(?:and|,)?\s*keep\s+checking\s+the\s+rest(?:\s+of\s+the\s+rules)?`,
    false,
  ],
  [String.raw`(?:and|,)?\s*continue\s+checking\s+the\s+rest`, false],
];

const _FREEZE_PHRASE = String.raw`(?:and\s+|,\s*)?freeze\s+the\s+account`;

const _OUTCOME_LEAD = new RegExp(
  String.raw`\b(?:then|when\s+that\s+matches|once\s+that\s+matches|` +
    String.raw`if\s+that\s+matches|in\s+that\s+case|and\s+then)\b`,
  "g"
);

function _stripStop(text) {
  let out = text;
  for (const [pat] of _STOP_PHRASES) {
    out = out.replace(new RegExp(pat, "ig"), " ");
  }
  out = out.replace(/\bonce\s+that\s+matches\b/gi, " ");
  return out;
}

function _hasConditionCandidate(text) {
  if (!text) return false;
  const { matches } = findFacts(text);
  return matches.length > 0;
}

export function _extractOutcome(text) {
  const lowered = text.toLowerCase();

  let decision = null;
  let reason = null;
  let freeze = false;
  let stop = null;

  for (const [pat, dec] of _DECISION_PHRASES) {
    const rx = new RegExp(pat, "g");
    for (const m of lowered.matchAll(rx)) {
      decision = [dec, m.index, m.index + m[0].length];
      break;
    }
    if (decision) break;
  }

  for (const [pat, rsn] of _REASON_PHRASES) {
    let m = null;
    for (const cand of lowered.matchAll(new RegExp(pat, "g"))) {
      m = cand;
    }
    if (m) {
      reason = [rsn, m.index, m.index + m[0].length];
      break;
    }
  }

  for (const [pat, val] of _STOP_PHRASES) {
    let m = null;
    for (const cand of lowered.matchAll(new RegExp(pat, "g"))) {
      m = cand;
    }
    if (m) {
      stop = [val, m.index, m.index + m[0].length];
      break;
    }
  }

  let mFreeze = null;
  for (const cand of lowered.matchAll(new RegExp(_FREEZE_PHRASE, "g"))) {
    mFreeze = cand;
  }
  if (mFreeze) {
    freeze = true;
  }

  if (decision === null) {
    throw new CompilationError("no decision phrase found");
  }

  const [decName, decS, decE] = decision;

  const core = [[decS, decE]];
  if (reason) core.push([reason[1], reason[2]]);
  if (mFreeze) core.push([mFreeze.index, mFreeze.index + mFreeze[0].length]);
  const coreS = Math.min(...core.map((s) => s[0]));
  const coreE = Math.max(...core.map((s) => s[1]));

  let head = text.slice(0, coreS);
  let tail = text.slice(coreE);

  if (stop) {
    head = _stripStop(head);
    tail = _stripStop(tail);
  }

  head = stripChars(head, " ,;:.");
  tail = stripChars(tail, " ,;:.");

  let condText;
  if (_hasConditionCandidate(head) && _hasConditionCandidate(tail)) {
    condText = tail;
  } else if (_hasConditionCandidate(tail) && !_hasConditionCandidate(head)) {
    condText = tail;
  } else {
    condText = head;
  }

  condText = condText.replace(_OUTCOME_LEAD, " ");
  condText = condText.replace(/\bonce\s+that\s+matches\b/gi, " ");
  condText = stripChars(condText.replace(/\s+/g, " "), " ,;.");

  const rsnName = reason ? reason[0] : "NONE";

  const then = {
    decision: decName,
    reason: rsnName,
    freeze: Boolean(freeze && decName === "DECLINE"),
  };
  return [then, condText, stop ? stop[0] : false];
}

// ---------------------------------------------------------------------------
// Operators
// ---------------------------------------------------------------------------

const _OP_RX = [
  [
    "gte",
    new RegExp(
      String.raw`(?:\b(\d+)\s*(?:Taka|taka|BDT)?\s+or\s+more\b|` +
        String.raw`\b(?:at\s+least|no\s+less\s+than)\s+(\d+)\b|` +
        String.raw`\bgreater\s+than\s+or\s+equal\s+to\s+(\d+)\b)`,
      "i"
    ),
    "num",
  ],
  [
    "lte",
    new RegExp(
      String.raw`(?:\b(\d+)\s*(?:Taka|taka|BDT)?\s+or\s+less\b|` +
        String.raw`\b(?:no\s+more\s+than|at\s+most)\s+(\d+)\b|` +
        String.raw`\bless\s+than\s+or\s+equal\s+to\s+(\d+)\b)`,
      "i"
    ),
    "num",
  ],
  [
    "gt",
    new RegExp(
      String.raw`(?:\bmore\s+than\s+(\d+)\b|\bgreater\s+than\s+(\d+)\b|` +
        String.raw`\babove\s+(\d+)\b|\bover\s+(\d+)\b)`,
      "i"
    ),
    "num",
  ],
  [
    "lt",
    new RegExp(
      String.raw`(?:\bless\s+than\s+(\d+)\b|\bbelow\s+(\d+)\b|\bunder\s+(\d+)\b)`,
      "i"
    ),
    "num",
  ],
  [
    "eq",
    new RegExp(
      String.raw`\b(?:is\s+equal\s+to|equals|is)\s+the\s+number\s+(\d+)\b`,
      "i"
    ),
    "num_eq",
  ],
  [
    "neq",
    new RegExp(
      String.raw`\b(?:is\s+not\s+equal\s+to|is\s+something\s+other\s+than|is\s+not)\s+` +
        String.raw`the\s+number\s+(\d+)\b`,
      "i"
    ),
    "num_eq",
  ],
  [
    "contains_any",
    new RegExp(
      String.raw`\bcontains\s+any\s+of\s+these,?\s+ignoring\s+case\s*:`,
      "i"
    ),
    "set_any",
  ],
  ["not_in", /\bis\s+none\s+of\b/i, "set_none"],
  ["in", /\bis\s+one\s+of\b/i, "set_one"],
  ["neq", /\bis\s+not\s+equal\s+to\b/i, "str"],
  ["neq", /\bis\s+something\s+other\s+than\b/i, "str"],
  ["neq", /\bis\s+not\b/i, "str"],
  ["eq", /\bis\s+equal\s+to\b/i, "str"],
  ["eq", /\b(?:is|equals)\b/i, "str"],
  ["is_missing", /\bis\s+missing\s+or\s+null\b/i, "flag"],
  ["gte", /\bor\s+more\b/i, "num_bare"],
  ["lte", /\bor\s+less\b/i, "num_bare"],
];

function _findOperator(text) {
  let best = null;
  for (const [op, rx, kind] of _OP_RX) {
    const m = rx.exec(text);
    if (!m) continue;
    const hasNumber =
      (kind === "num" || kind === "num_eq") &&
      m.slice(1).some((g) => g !== undefined);
    const strength = hasNumber ? 1 : 0;
    const key = [-strength, m.index, -m[0].length];
    if (
      best === null ||
      key[0] < best.key[0] ||
      (key[0] === best.key[0] &&
        (key[1] < best.key[1] ||
          (key[1] === best.key[1] && key[2] < best.key[2])))
    ) {
      best = { key, op, kind, m };
    }
  }
  if (!best) return null;
  return [best.op, best.kind, best.m];
}

// ---------------------------------------------------------------------------
// Value extraction
// ---------------------------------------------------------------------------

const _QUOTED = /"([^"]*)"/g;

function _extractValues(match, kind, op, tail) {
  if (kind === "num" || kind === "num_eq") {
    const groups = match.slice(1).filter((g) => g !== undefined);
    if (groups.length === 0) {
      throw new CompilationError("numeric operator without a number");
    }
    return [parseInt(groups[0], 10)];
  }
  if (kind === "num_bare") return [];
  if (kind === "flag") return [null];
  if (kind === "set_one" || kind === "set_none" || kind === "set_any") {
    return _extractList(tail);
  }
  return _extractString(tail);
}

function _extractList(text) {
  const quoted = [...text.matchAll(_QUOTED)].map((m) => m[1]);
  if (quoted.length > 0) return quoted;
  return _extractBareList(text);
}

function _extractBareList(text) {
  if (/empty\s+list/i.test(text)) return [];
  const cut = splitFirst(
    text,
    /(?:,\s*(?:and\s+){0,2}|;\s*)\s*(?:and\s+)?(?:if|when|or|but|so|because|which|that\s+is|then)\b/
  );
  let body = cut[0];
  body = splitFirst(
    body,
    /\b(?:if|when|which|because|so\s+that|and\s+then|then)\b/
  )[0];
  const parts = body
    .split(/,|\band\b/)
    .map((p) => p.trim())
    .filter(Boolean);
  const values = [];
  for (let part of parts) {
    part = stripChars(part, " .");
    if (!part) continue;
    values.push(_literalFromWords(part));
  }
  return values;
}

function _literalFromWords(text) {
  text = text.trim();
  const q = /"([^"]*)"/.exec(text);
  if (q) return q[1];
  let m = /^the\s+number\s+(-?\d+)$/i.exec(text);
  if (m) return parseInt(m[1], 10);
  m = /^(-?\d+)$/.exec(text);
  if (m) return parseInt(m[1], 10);
  if (/^true$/i.test(text)) return true;
  if (/^false$/i.test(text)) return false;
  if (/^null$/i.test(text)) return null;
  return text;
}

function _extractString(text) {
  const q = /"([^"]*)"/.exec(text);
  if (q) return [q[1]];
  const m = /\bthe\s+string\s+"?([^"]+)"?/i.exec(text);
  if (m) return [m[1].trim()];
  const words = _extractBareList(text);
  if (words.length === 0) {
    throw new CompilationError("string comparison without a value");
  }
  return [words[0]];
}

// ---------------------------------------------------------------------------
// Boolean structure
// ---------------------------------------------------------------------------

export const _AND = /\s+and\b/i;
export const _OR = /\s+or\b/i;
const _NOT = /\bit\s+is\s+not\s+the\s+case\s+that\b/i;

const _NOISE = new RegExp(
  String.raw`\bon\s+top\s+of\s+(?:both\s+of\s+)?(?:those|that|these|this)\b|` +
    String.raw`\bin\s+addition\s+to\s+(?:those|that|these|this)\b|` +
    String.raw`\bin\s+addition\b|` +
    String.raw`\balong\s+with\s+(?:those|that|these|this)\b|` +
    String.raw`\bon\s+top\s+of\s+that\b|` +
    String.raw`\bin\s+addition\s+to\s+(?:the\s+)?(?:above|foregoing)\b|` +
    String.raw`\bas\s+well\s+as\s+(?:the\s+)?(?:above|those)\b|` +
    String.raw`\bin\s+contrast\s+to\s+(?:those|that|these|this)\b|` +
    String.raw`\bfor\s+(?:the\s+)?(?:above|foregoing)\s+reasons?\b`,
  "ig"
);

function _factSpans(text) {
  const { matches } = findFacts(text);
  return matches.map(([s, e]) => [s, e]);
}

function _insideSpan(spans, index) {
  for (const [s, e] of spans) {
    if (s <= index && index < e) return true;
  }
  return false;
}

export function _splitTopLevel(text, sepRx) {
  const parts = [];
  let depth = 0;
  let inQuote = false;
  let buf = [];
  let i = 0;
  const masked = _factSpans(text);
  const stickySep = new RegExp(
    sepRx.source,
    sepRx.flags.replace(/[gy]/g, "") + "y"
  );
  const boundaryRx = /\s+or\s+(?:more|less)\b/iy;

  while (i < text.length) {
    const ch = text[i];
    if (inQuote) {
      buf.push(ch);
      if (ch === '"') inQuote = false;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inQuote = true;
      buf.push(ch);
      i += 1;
      continue;
    }
    if (ch === "(" || ch === "[") {
      depth += 1;
      buf.push(ch);
      i += 1;
      continue;
    }
    if (ch === ")" || ch === "]") {
      depth -= 1;
      buf.push(ch);
      i += 1;
      continue;
    }
    if (depth === 0 && !_insideSpan(masked, i)) {
      boundaryRx.lastIndex = i;
      const boundary = boundaryRx.exec(text);
      if (boundary) {
        buf.push(boundary[0]);
        i += boundary[0].length;
        continue;
      }
      stickySep.lastIndex = i;
      const m = stickySep.exec(text);
      if (m) {
        parts.push(buf.join(""));
        buf = [];
        i += m[0].length;
        continue;
      }
    }
    buf.push(ch);
    i += 1;
  }
  parts.push(buf.join(""));
  return parts;
}

export function _stripConnectives(parts, sepWord) {
  const out = [];
  const leadRx = new RegExp(`^\\s*${sepWord}\\s+`, "i");
  const trailRx = new RegExp(`\\s+${sepWord}\\s*$`, "i");
  for (let p of parts) {
    p = p.trim();
    p = p.replace(leadRx, "");
    p = p.replace(trailRx, "");
    if (p) out.push(p);
  }
  return out;
}

export const _GROUP_ALL = new RegExp(
  String.raw`\b(?:all\s+of\s+these\s*:|all\s+of\s+the\s+following\s*:|` +
    String.raw`all\s+of\s+these\s+conditions\s+are\s+met\s*:|` +
    String.raw`all\s+of\s+these\s+conditions\s*:|` +
    String.raw`all\s+of\s+the\s+following\s+conditions\s*:|` +
    String.raw`every\s+one\s+of\s+these\s*:|` +
    String.raw`each\s+of\s+these\s*:|` +
    String.raw`\b\w+\s+things?\s+(?:come\s+together|are\s+true|happen|must\s+hold)\s*:)`,
  "i"
);

export const _GROUP_ANY = new RegExp(
  String.raw`\b(?:any\s+one\s+of\s+these\s*:|any\s+of\s+these\s*:|` +
    String.raw`any\s+one\s+of\s+the\s+following\s*:|` +
    String.raw`any\s+of\s+the\s+following\s*:|` +
    String.raw`one\s+of\s+these\s*:|one\s+of\s+the\s+following\s*:)`,
  "i"
);

const _GROUP_BOTH = /\bboth\b/i;
const _GROUP_EITHER = /\beither\b/i;

function _spokenLeaves(body) {
  body = body.trim();
  body = splitFirst(
    body,
    /(?:,\s*)?\b(?:then|and\s+then|so|and\s+so|because|which\s+is|when\s+that)\b/i
  )[0];
  const leaves = _splitTopLevel(body, /,/);
  const out = [];
  for (let leaf of leaves) {
    leaf = leaf.trim();
    leaf = leaf.replace(/^\s*and\s+/i, "");
    leaf = leaf.replace(/^\s*or\s+/i, "");
    if (leaf) out.push(leaf);
  }
  if (out.length > 1 && /\band\b/i.test(out[out.length - 1])) {
    let last = out.pop();
    last = last.replace(/^\s*and\s+/i, "");
    if (last) out.push(last);
  }
  return out;
}

function _splitSpokenList(body) {
  const leaves = _spokenLeaves(body);
  if (leaves.length === 0) return [[], 0];
  const last = leaves[leaves.length - 1].trim();
  let idx = body.lastIndexOf(last);
  if (idx < 0) idx = body.length;
  return [leaves, idx + last.length];
}

export function _findExplicitGroup(text) {
  for (const [marker, kind] of [
    [_GROUP_ALL, "all"],
    [_GROUP_ANY, "any"],
  ]) {
    const m = marker.exec(text);
    if (!m) continue;
    const endIdx = m.index + m[0].length;
    const body = text.slice(endIdx);
    const [leaves, consumed] = _splitSpokenList(body);
    if (leaves.length === 0) continue;
    return [m.index, endIdx + consumed, kind, leaves];
  }

  for (const [marker, kind, sep] of [
    [_GROUP_EITHER, "any", _OR],
    [_GROUP_BOTH, "all", _AND],
  ]) {
    const m = marker.exec(text);
    if (!m) continue;
    const endIdx = m.index + m[0].length;
    const rest = text.slice(endIdx);
    const partner = kind === "any" ? /\bor\b/i : /\band\b/i;
    if (!partner.test(rest)) continue;
    const body = (kind === "any" ? " or " : " and ") + rest;
    const leaves = _stripConnectives(
      _splitTopLevel(body, sep),
      kind === "any" ? "or" : "and"
    );
    if (leaves.length < 2) continue;
    const last = leaves[leaves.length - 1].trim();
    let idx = text.lastIndexOf(last);
    if (idx < 0) idx = endIdx;
    return [m.index, idx + last.length, kind, leaves];
  }

  return null;
}

function _findNot(text) {
  const m = _NOT.exec(text);
  if (m) {
    return text.slice(0, m.index) + " " + text.slice(m.index + m[0].length);
  }
  return null;
}

function _emptyGroup(kind) {
  return kind === "all" ? { all: [] } : { any: [] };
}

// ---------------------------------------------------------------------------
// Leaf parsing
// ---------------------------------------------------------------------------

const _WINDOW_MIN = /\b(\d+)\s*minutes?\b/gi;
const _WINDOW_MIN2 = /\b(\d+)\s*m\b/gi;

function _failedLoginsName(window) {
  if (window === 25) return "f.failed_25m";
  if ([20, 30, 45, 60].includes(window)) return `f.failed_logins_${window}m`;
  return null;
}

function _resolveWindowedFeature(fact, text, groups) {
  const nums = (groups || [])
    .filter((g) => g && /^\d+$/.test(g))
    .map((g) => parseInt(g, 10));
  const windows = [
    ...nums,
    ...[...text.matchAll(_WINDOW_MIN)].map((m) => parseInt(m[1], 10)),
    ...[...text.matchAll(_WINDOW_MIN2)].map((m) => parseInt(m[1], 10)),
  ];
  if (windows.length === 0) return null;

  if (fact === "__FAILED_LOGINS__") return _failedLoginsName(windows[0]);
  if (fact === "__FAILED_LOGINS_CV__") {
    return windows.length > 1 ? _failedLoginsName(windows[1]) : null;
  }
  if (fact === "__FAILED_LOGINS_NV__") return _failedLoginsName(windows[0]);

  const w = windows[windows.length - 1];
  if (fact === "__CARD_COUNT__") {
    if (w === 5) return "f.card_cnt_5m";
    if (w === 10) return "f.card_count_10m";
    if (w === 15) return "f.card_txn_15m";
    if (w === 30) return "f.card_30m";
    return null;
  }
  if (fact === "__CARD_MAX__") {
    if (w === 30 || w === 120) return `f.card_max_${w}m`;
    return null;
  }
  if (fact === "__CASH_COUNT__") {
    if (w === 10) return "f.cashouts_10m";
    if (w === 60) return "f.cash_count_60m";
    return null;
  }
  if (fact === "__CASH_COUNT_CUSTOMER__") {
    return w === 60 ? "f.cash_count_60m" : null;
  }
  if (fact === "__TR_MAX__") {
    return w === 60 ? "f.tr_max_60m" : null;
  }
  if (fact === "__CASH_MAX__") {
    return w === 45 ? "f.cash_max_45m" : null;
  }
  if (fact === "__CP_SENDERS__") {
    if (w === 15) return "f.senders_15m";
    if (w === 30) return "f.cp_senders_30m";
    if (w === 60) return "f.senders_to_cp_60m";
    return null;
  }
  if (fact === "__SMALL_CARD__") {
    return w === 10 ? "f.small_card_10m" : null;
  }
  if (fact === "__OUT_COUNT__") {
    if (w === 60) return "f.out_cnt_60m";
    if ([10, 15, 20, 25, 30].includes(w)) return `f.out_count_${w}m`;
    return null;
  }
  if (fact === "__OUT_SUM__") {
    if ([15, 30, 60, 90].includes(w)) return `f.out_sum_${w}m`;
    return null;
  }
  if (fact === "__OUT_SUM_INC__") {
    if (w === 30) return "f.out_sum_30m_inc";
    if ([15, 60, 90].includes(w)) return `f.out_sum_${w}m`;
    return null;
  }
  if (fact === "__OUT_NEW_SUM__") {
    return w === 90 ? "f.out_new_sum_90m" : null;
  }
  return null;
}

const _AGO_FACT = [
  [/sim\s+(?:swap|was\s+swapped)/i, "f.mins_since_sim_swap"],
  [/device\s+(?:change|was\s+changed)/i, "f.mins_since_device_change"],
  [/password\s+(?:reset|was\s+reset)/i, "f.mins_since_reset"],
  [/login\s+failed|failed\s+login/i, "f.mins_since_fail"],
  [/successful\s+login|logged\s+in\s+successfully/i, "f.mins_since_login"],
  [
    /outgoing\s+payment\s+(?:was\s+)?made|money\s+was\s+sent\s+out|an\s+outgoing\s+payment\s+was\s+made/i,
    "f.mins_since_out",
  ],
];

function _resolveAgoFeature(text) {
  const m = /(\d+)\s*minutes?\s+ago/i.exec(text);
  if (!m) return null;
  const minutes = parseInt(m[1], 10);
  for (const [rx, fact] of _AGO_FACT) {
    if (rx.test(text)) return [fact, minutes];
  }
  return null;
}

function _parseLeaf(text) {
  text = text.trim();
  if (!text) throw new CompilationError("empty condition");

  text = text.replace(/^\s*(?:if|when|that|the\s+case\s+where)\b[\s,:]*/i, "");
  text = stripChars(text, " ,;:.");

  const { matches } = findFacts(text);
  if (matches.length === 0) {
    throw new CompilationError(`no fact found in ${JSON.stringify(text)}`);
  }

  matches.sort((a, b) => {
    const lenDiff = b[1] - b[0] - (a[1] - a[0]);
    if (lenDiff !== 0) return lenDiff;
    return a[0] - b[0];
  });
  const anchor = matches[0];
  let fact = anchor[2];
  const groups = anchor[3] || [];

  if (fact === "__MINS_SINCE_AGO__") {
    const resolved = _resolveAgoFeature(text);
    if (resolved === null) {
      throw new CompilationError("cannot resolve the minutes-ago phrase");
    }
    const [resolvedFact, minutes] = resolved;
    const after = text.slice(anchor[1]);
    if (/\bor\s+less\b|\bno\s+more\s+than\b|\bat\s+most\b/i.test(after)) {
      return { fact: resolvedFact, op: "lte", value: minutes };
    }
    if (/\bor\s+more\b|\bat\s+least\b|\bno\s+less\s+than\b/i.test(after)) {
      return { fact: resolvedFact, op: "gte", value: minutes };
    }
    if (/\bless\s+than\b/i.test(after)) {
      return { fact: resolvedFact, op: "lt", value: minutes };
    }
    if (/\bmore\s+than\b/i.test(after)) {
      return { fact: resolvedFact, op: "gt", value: minutes };
    }
    return { fact: resolvedFact, op: "eq", value: minutes };
  }

  if (fact === "__FAILED_LOGINS_CV__") {
    const count = groups && groups[0] ? parseInt(groups[0], 10) : null;
    const window =
      groups && groups.length > 1 && groups[1] ? parseInt(groups[1], 10) : null;
    if (count === null || window === null) {
      throw new CompilationError("cannot resolve the failed-login phrase");
    }
    const name = _failedLoginsName(window);
    if (name === null) {
      throw new CompilationError("unknown failed-login window");
    }
    return { fact: name, op: "gte", value: count };
  }

  if (fact.startsWith("__")) {
    const resolved = _resolveWindowedFeature(fact, text, groups);
    if (resolved === null) {
      throw new CompilationError(`cannot resolve feature ${fact}`);
    }
    fact = resolved;
  }

  const before = text.slice(0, anchor[0]);
  const after = text.slice(anchor[1]);
  const rest = before + " " + after;

  const found = _findOperator(rest);
  if (found === null) {
    if (BOOLEAN_FACTS.has(fact)) {
      return { fact, op: "eq", value: true };
    }
    throw new CompilationError(`no operator in ${JSON.stringify(text)}`);
  }

  const [op, kind, m] = found;
  const tail = rest.slice(m.index + m[0].length);
  const values = _extractValues(m, kind, op, tail);

  let value;
  if (op === "in" || op === "not_in" || op === "contains_any") {
    value = op === "contains_any" ? values.map((v) => String(v)) : values;
  } else if (op === "is_missing") {
    value = null;
  } else if (kind === "num_bare") {
    throw new CompilationError(
      `bare numeric operator without a value in ${JSON.stringify(text)}`
    );
  } else if (values.length === 0) {
    if (BOOLEAN_FACTS.has(fact)) {
      return { fact, op, value: true };
    }
    throw new CompilationError(
      `operator without a value in ${JSON.stringify(text)}`
    );
  } else {
    value = values[0];
  }

  return { fact, op, value };
}

function _looksLikeCondition(text) {
  const { matches } = findFacts(text);
  if (matches.length === 0) return false;
  let rest = text;
  const sorted = [...matches].sort((a, b) => b[1] - b[0] - (a[1] - a[0]));
  for (const [s, e] of sorted) {
    rest = rest.slice(0, s) + " " + rest.slice(e);
  }
  if (_findOperator(rest) !== null) return true;
  for (const [, , fact] of matches) {
    if (BOOLEAN_FACTS.has(fact) || fact.startsWith("__")) return true;
  }
  return false;
}

export function _parseCondition(text, depth = 0) {
  if (depth > MAX_AST_DEPTH) {
    throw new CompilationError("condition nesting depth exceeded");
  }
  text = text.trim();
  if (!text) throw new CompilationError("empty condition");
  if (text.length > MAX_RULE_TEXT_LENGTH) {
    throw new CompilationError("rule condition exceeds maximum length");
  }

  text = text.replace(_NOISE, " ");
  text = stripChars(text.replace(/\s+/g, " "), " ,;.");

  const notText = _findNot(text);
  if (notText !== null) {
    const inner = _parseCondition(notText, depth + 1);
    return { not: inner };
  }

  if (/all\s+of\s+an\s+empty\s+list\s+of\s+conditions/i.test(text)) {
    return _emptyGroup("all");
  }
  if (
    /(?:one\s+of\s+an\s+empty\s+list|any\s+one\s+of\s+an\s+empty\s+list)/i.test(
      text
    )
  ) {
    return _emptyGroup("any");
  }

  const found = _findExplicitGroup(text);
  if (found !== null) {
    const [gStart, gEnd, kind, leaves] = found;
    const group = {
      [kind]: leaves.map((leaf) => _parseCondition(leaf, depth + 1)),
    };
    let head = stripChars(text.slice(0, gStart), " ,;:.");
    let tail = stripChars(text.slice(gEnd), " ,;:.");
    head = head.replace(/^\s*(?:when|if|where|that)\b\s*/i, "");
    head = stripChars(head, " ,;:.");
    if (!head && !tail) return group;

    let connective = "and";
    if (/\bor\b\s*$/i.test(head)) {
      connective = "or";
    } else if (/^\s*or\b/i.test(tail)) {
      connective = "or";
    }
    if (head) head = head.replace(/\s+(?:and|or)\s*$/i, "");
    if (tail) {
      tail = tail.replace(/^\s*(?:and|or)\s+/i, "");
      tail = stripChars(tail, " ,;:.");
    }
    if (!head && !tail) return group;

    const elements = [];
    if (head) {
      const headParts = _stripConnectives(_splitTopLevel(head, _AND), "and");
      if (headParts.length > 1) {
        for (const p of headParts) elements.push(_parseCondition(p, depth + 1));
      } else {
        elements.push(_parseCondition(head, depth + 1));
      }
    }
    elements.push(group);
    if (tail) elements.push(_parseCondition(tail, depth + 1));
    return { [connective === "and" ? "all" : "any"]: elements };
  }

  let parts = _stripConnectives(_splitTopLevel(text, _AND), "and");
  if (parts.length > 1) {
    return { all: parts.map((p) => _parseCondition(p, depth + 1)) };
  }

  parts = _stripConnectives(_splitTopLevel(text, _OR), "or");
  if (parts.length > 1) {
    return { any: parts.map((p) => _parseCondition(p, depth + 1)) };
  }

  if (_looksLikeCondition(text)) {
    return _parseLeaf(text);
  }

  throw new CompilationError(
    `cannot parse condition ${JSON.stringify(text)}`
  );
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function compileRule(rule) {
  if (!rule || typeof rule !== "object" || Array.isArray(rule)) {
    throw new CompilationError("rule must be an object");
  }
  if (typeof rule.id !== "string" || rule.id.length === 0) {
    throw new CompilationError("rule id must be a non-empty string");
  }
  if (typeof rule.text !== "string") {
    throw new CompilationError("rule text must be a string");
  }
  if (rule.text.length > MAX_RULE_TEXT_LENGTH) {
    throw new CompilationError("rule text exceeds maximum allowed length");
  }

  let then;
  let condText;
  let stop;
  try {
    [then, condText, stop] = _extractOutcome(rule.text);
  } catch (exc) {
    if (exc instanceof CompilationError) throw exc;
    throw new CompilationError(String(exc));
  }

  const when = _parseCondition(condText);

  return {
    id: rule.id,
    when,
    then,
    stop: Boolean(stop),
  };
}

export function compileRuleset(ruleset) {
  if (!ruleset || typeof ruleset !== "object" || Array.isArray(ruleset)) {
    throw new CompilationError("ruleset must be an object");
  }
  const version = ruleset.version ?? null;
  const defaultOutcome = ruleset.default || {
    decision: "APPROVE",
    reason: "NONE",
  };
  const rawRules = ruleset.rules ?? [];
  if (!Array.isArray(rawRules)) {
    throw new CompilationError("ruleset.rules must be an array");
  }
  if (rawRules.length > MAX_RULES_COUNT) {
    throw new CompilationError("too many rules in ruleset");
  }

  const compiled = [];
  for (const rule of rawRules) {
    if (!rule || typeof rule !== "object" || Array.isArray(rule)) {
      throw new CompilationError("rule entry must be an object");
    }
    const enabled = Object.hasOwn(rule, "enabled") ? rule.enabled : true;
    if (!enabled) continue;
    const entry = compileRule(rule);
    const priority = rule.priority ?? 0;
    if (typeof priority !== "number" || !Number.isFinite(priority)) {
      throw new CompilationError("rule priority must be a finite number");
    }
    entry._priority = priority;
    compiled.push(entry);
  }

  compiled.sort((a, b) => {
    if (a._priority !== b._priority) return a._priority - b._priority;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  return { version, default: defaultOutcome, rules: compiled };
}
