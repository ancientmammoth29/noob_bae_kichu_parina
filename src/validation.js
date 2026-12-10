/**
 * Event validation and ISO-8601 timestamp parsing.
 *
 * Each invalid test event has exactly one problem, so validation stops at the
 * first problem found and reports it as ValidationError(status, code).
 */

import {
  AGE_BANDS,
  ENTRY_MODES,
  EVENT_TYPES,
  RAILS,
  SEGMENTS,
  VERDICTS,
} from "./keywords.js";

export class ValidationError extends Error {
  constructor(status, code) {
    super(code);
    this.name = "ValidationError";
    this.status = status;
    this.code = code;
  }
}

function _err(code) {
  return new ValidationError(400, code);
}

function _isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export const MAX_SESSION_ID_LENGTH = 512;
export const MAX_GAP_TIMEOUT_MS = 60000;
export const MAX_SEQ = 1000000000;

function _isInt(value) {
  return typeof value === "number" && Number.isSafeInteger(value);
}

function _isNonEmptyStr(value) {
  return typeof value === "string" && value !== "";
}

function _require(event, key) {
  if (!Object.hasOwn(event, key) || event[key] === null || event[key] === undefined) {
    throw _err("MISSING_FIELD");
  }
  return event[key];
}

function _requireInt(event, key) {
  const value = _require(event, key);
  if (!_isInt(value)) throw _err("INVALID_FIELD");
  return value;
}

function _requireStr(event, key) {
  const value = _require(event, key);
  if (typeof value !== "string") throw _err("INVALID_FIELD");
  return value;
}

function _requireBool(event, key) {
  const value = _require(event, key);
  if (typeof value !== "boolean") throw _err("INVALID_FIELD");
  return value;
}

const _ISO_RX =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(?:(Z|[+-]\d{2}:?\d{2}))?)?$/;

function _daysInMonth(year, month) {
  if (month === 2) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return leap ? 29 : 28;
  }
  if (month === 4 || month === 6 || month === 9 || month === 11) return 30;
  return 31;
}

/**
 * Parse an ISO-8601 date or datetime string matching Python `datetime.fromisoformat`.
 * Preserves the wall-clock date & hour in the string's own timezone offset
 * (e.g. `+06:00` Dhaka time), regardless of the host/Worker local timezone.
 *
 * Returns null if invalid.
 */
export function parseIsoTimestamp(value) {
  if (typeof value !== "string") return null;
  const m = _ISO_RX.exec(value);
  if (!m) return null;

  const year = parseInt(m[1], 10);
  const month = parseInt(m[2], 10);
  const day = parseInt(m[3], 10);
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > _daysInMonth(year, month)) return null;

  const hour = m[4] !== undefined ? parseInt(m[4], 10) : 0;
  const minute = m[5] !== undefined ? parseInt(m[5], 10) : 0;
  const second = m[6] !== undefined ? parseInt(m[6], 10) : 0;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) {
    return null;
  }

  let ms = 0;
  if (m[7] !== undefined) {
    ms = parseInt(m[7].slice(0, 3).padEnd(3, "0"), 10);
  }

  let offsetMinutes = 0;
  if (m[8] !== undefined) {
    const tz = m[8];
    if (tz !== "Z") {
      const sign = tz[0] === "-" ? -1 : 1;
      const digits = tz.slice(1).replace(":", "");
      const tzH = parseInt(digits.slice(0, 2), 10);
      const tzM = parseInt(digits.slice(2, 4), 10);
      if (tzH > 23 || tzM > 59) return null;
      offsetMinutes = sign * (tzH * 60 + tzM);
    }
  }

  const wallUtcMs = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  const epochMs = wallUtcMs - offsetMinutes * 60000;
  const dayNumber = Math.floor(Date.UTC(year, month - 1, day) / 86400000);

  return { epochMs, year, month, day, hour, dayNumber };
}

function _validTs(value) {
  return parseIsoTimestamp(value) !== null;
}

function _checkCustomer(block) {
  if (!_isPlainObject(block)) throw _err("INVALID_FIELD");
  for (const key of ["id", "segment", "age_band", "home_geo"]) {
    if (!Object.hasOwn(block, key) || block[key] === null || block[key] === undefined) {
      throw _err("MISSING_FIELD");
    }
  }
  for (const key of ["account_age_days", "last_active_days", "avg_monthly_out"]) {
    if (!Object.hasOwn(block, key) || block[key] === null || block[key] === undefined) {
      throw _err("MISSING_FIELD");
    }
    if (!_isInt(block[key])) throw _err("INVALID_FIELD");
  }
  if (block.account_age_days < 0 || block.last_active_days < 0) {
    throw _err("INVALID_FIELD");
  }
  if (block.avg_monthly_out < 0) throw _err("INVALID_FIELD");
  if (!_isNonEmptyStr(block.id)) throw _err("INVALID_FIELD");
  if (!SEGMENTS.has(block.segment)) throw _err("INVALID_FIELD");
  if (!AGE_BANDS.has(block.age_band)) throw _err("INVALID_FIELD");
  if (typeof block.home_geo !== "string") throw _err("INVALID_FIELD");
}

function _checkCounterparty(block) {
  if (!_isPlainObject(block)) throw _err("INVALID_FIELD");
  for (const key of ["account_id", "bank", "name"]) {
    if (!Object.hasOwn(block, key) || block[key] === null || block[key] === undefined) {
      throw _err("MISSING_FIELD");
    }
    if (typeof block[key] !== "string") throw _err("INVALID_FIELD");
  }
  if (!Object.hasOwn(block, "first_seen")) throw _err("MISSING_FIELD");
  const fs = block.first_seen;
  if (fs !== null) {
    if (typeof fs !== "string" || !_validTs(fs)) throw _err("INVALID_FIELD");
  }
}

function _checkMerchant(block) {
  if (!_isPlainObject(block)) throw _err("INVALID_FIELD");
  for (const key of ["id", "category", "country"]) {
    if (!Object.hasOwn(block, key) || block[key] === null || block[key] === undefined) {
      throw _err("MISSING_FIELD");
    }
    if (typeof block[key] !== "string") throw _err("INVALID_FIELD");
  }
}

function _checkBeneficiary(block) {
  if (!_isPlainObject(block)) throw _err("INVALID_FIELD");
  for (const key of ["account_id", "bank", "name"]) {
    if (!Object.hasOwn(block, key) || block[key] === null || block[key] === undefined) {
      throw _err("MISSING_FIELD");
    }
    if (typeof block[key] !== "string") throw _err("INVALID_FIELD");
  }
}

function _checkAmount(event) {
  const amount = _require(event, "amount");
  if (!_isInt(amount) || amount <= 0) throw _err("INVALID_FIELD");
  return amount;
}

function _checkConfig(config) {
  if (!_isPlainObject(config)) throw _err("INVALID_FIELD");
  for (const key of [
    "night_start",
    "night_end",
    "hold_capacity_per_hour",
    "gap_timeout_ms",
    "accounts",
    "rules",
  ]) {
    if (!Object.hasOwn(config, key) || config[key] === null || config[key] === undefined) {
      throw _err("MISSING_FIELD");
    }
  }
  if (!_validTs(config.night_start)) throw _err("INVALID_FIELD");
  if (!_validTs(config.night_end)) throw _err("INVALID_FIELD");
  if (!_isInt(config.hold_capacity_per_hour) || config.hold_capacity_per_hour < 0) {
    throw _err("INVALID_FIELD");
  }
  if (
    !_isInt(config.gap_timeout_ms) ||
    config.gap_timeout_ms < 0 ||
    config.gap_timeout_ms > MAX_GAP_TIMEOUT_MS
  ) {
    throw _err("INVALID_FIELD");
  }
  if (!Array.isArray(config.accounts)) throw _err("INVALID_FIELD");
  for (const acct of config.accounts) {
    if (!_isPlainObject(acct)) throw _err("INVALID_FIELD");
    for (const key of ["account_id", "customer_id", "balance"]) {
      if (!Object.hasOwn(acct, key) || acct[key] === null || acct[key] === undefined) {
        throw _err("MISSING_FIELD");
      }
    }
    if (typeof acct.account_id !== "string" || typeof acct.customer_id !== "string") {
      throw _err("INVALID_FIELD");
    }
    if (!_isInt(acct.balance)) throw _err("INVALID_FIELD");
  }
  if (!_isPlainObject(config.rules)) throw _err("INVALID_FIELD");
}

/**
 * Validate a decoded event.
 * Returns `[event, type]`. Throws `ValidationError` on the first problem found.
 */
export function validateEvent(event) {
  if (!_isPlainObject(event)) throw _err("MALFORMED_JSON");

  const etype = event.type;
  if (etype === undefined || etype === null) throw _err("MISSING_FIELD");
  if (typeof etype !== "string") throw _err("INVALID_FIELD");
  if (!EVENT_TYPES.has(etype)) throw _err("UNKNOWN_TYPE");

  if (
    !Object.hasOwn(event, "session_id") ||
    event.session_id === null ||
    event.session_id === undefined
  ) {
    throw _err("MISSING_FIELD");
  }
  if (
    typeof event.session_id !== "string" ||
    event.session_id.length > MAX_SESSION_ID_LENGTH
  ) {
    throw _err("INVALID_FIELD");
  }

  if (
    !Object.hasOwn(event, "seq") ||
    event.seq === null ||
    event.seq === undefined
  ) {
    throw _err("MISSING_FIELD");
  }
  if (!_isInt(event.seq) || event.seq < 1 || event.seq > MAX_SEQ) {
    throw _err("INVALID_FIELD");
  }

  if (
    !Object.hasOwn(event, "ts") ||
    event.ts === null ||
    event.ts === undefined
  ) {
    throw _err("MISSING_FIELD");
  }
  if (!_validTs(event.ts)) throw _err("INVALID_FIELD");

  if (etype === "SESSION_START") {
    _checkConfig(_require(event, "config"));
  } else if (etype === "SESSION_END") {
    // No extra fields required
  } else if (etype === "RULES_UPDATE") {
    const rules = _require(event, "rules");
    if (!_isPlainObject(rules)) throw _err("INVALID_FIELD");
  } else if (etype === "LOGIN") {
    _checkCustomer(_require(event, "customer"));
    _requireStr(event, "device_id");
    _requireStr(event, "geo");
    _requireBool(event, "success");
  } else if (etype === "SIM_SWAP") {
    _checkCustomer(_require(event, "customer"));
  } else if (etype === "DEVICE_CHANGE") {
    _checkCustomer(_require(event, "customer"));
    _requireStr(event, "old_device_id");
    _requireStr(event, "new_device_id");
  } else if (etype === "PASSWORD_RESET") {
    _checkCustomer(_require(event, "customer"));
    _requireStr(event, "device_id");
    _requireStr(event, "method");
  } else if (etype === "BENEFICIARY_ADD") {
    _checkCustomer(_require(event, "customer"));
    _checkBeneficiary(_require(event, "beneficiary"));
  } else if (etype === "TRANSFER") {
    _checkCustomer(_require(event, "customer"));
    _requireStr(event, "account_id");
    _checkAmount(event);
    const rail = _requireStr(event, "rail");
    if (!RAILS.has(rail)) throw _err("INVALID_FIELD");
    _requireStr(event, "device_id");
    _requireStr(event, "geo");
    _checkCounterparty(_require(event, "counterparty"));
  } else if (etype === "MFS_CASHOUT") {
    _checkCustomer(_require(event, "customer"));
    _requireStr(event, "account_id");
    _checkAmount(event);
    _requireStr(event, "agent_id");
    _requireStr(event, "geo");
  } else if (etype === "CARD_TXN") {
    _checkCustomer(_require(event, "customer"));
    _requireStr(event, "account_id");
    _checkAmount(event);
    _requireStr(event, "card_id");
    _checkMerchant(_require(event, "merchant"));
    const entry = _requireStr(event, "entry_mode");
    if (!ENTRY_MODES.has(entry)) throw _err("INVALID_FIELD");
  } else if (etype === "BILL_PAY") {
    _checkCustomer(_require(event, "customer"));
    _requireStr(event, "account_id");
    _checkAmount(event);
    _requireStr(event, "biller_category");
  } else if (etype === "SALARY_CREDIT") {
    _checkCustomer(_require(event, "customer"));
    _requireStr(event, "account_id");
    _checkAmount(event);
    _requireStr(event, "source");
  } else if (etype === "REMITTANCE_IN") {
    _checkCustomer(_require(event, "customer"));
    _requireStr(event, "account_id");
    _checkAmount(event);
    _requireStr(event, "source_country");
  } else if (etype === "ANALYST_VERDICT") {
    const ref = _requireInt(event, "ref_seq");
    if (ref < 1) throw _err("INVALID_FIELD");
    const verdict = _requireStr(event, "verdict");
    if (!VERDICTS.has(verdict)) throw _err("INVALID_FIELD");
  }

  return [event, etype];
}
