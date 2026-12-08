const assert = require('assert');

/**
 * Future TODO: cache recently used connections to providers
 * to avoid connection overhead during a call.
 * Will need to periodically age them out to avoid memory leaks.
 */
//const nuanceClientMap = new Map();

const debug = require('debug')('jambonz:realtimedb-helpers');

function makeBasicAuthHeader(username, password) {
  if (!username || !password) return {};
  const creds = `${encodeURIComponent(username)}:${password || ''}`;
  const header = `Basic ${toBase64(creds)}`;
  return {Authorization: header};
}

function makeCallKey(accountSid, callSid) {
  return `call:${accountSid}:${callSid}`;
}

/* one account's live calls, so listing them never walks the whole platform's call set */
function makeAccountCallSetKey(accountSid) {
  return `active-call-sids:${accountSid}`;
}

/* call keys are call:<accountSid>:<callSid> */
function accountSidFromCallKey(key) {
  return key.split(':')[1];
}

function makePatternForQueueScan(accountSid, pattern) {
  return `queue:${accountSid}:${pattern || '*'}`;
}

function makePatternForConferenceScan(accountSid, pattern) {
  return `conf:${accountSid}:${pattern || '*'}`;
}

const toBase64 = (str) => Buffer.from(str || '', 'utf8').toString('base64');

const noopLogger = {
  info: () => {},
  debug: () => {},
  error: () => {}
};

function filterNullsAndObjects(obj) {
  debug(obj, 'filtering start');
  assert(typeof obj === 'object' && obj !== null);
  const filtered = Object.keys(obj)
    .filter((key) => obj[key] !== null && typeof obj[key] !== 'undefined' && typeof obj[key] !== 'object')
    .reduce((o, key) => {
      o[key] = obj[key];
      return o;
    }, {});
  debug(filtered, 'filtering done');
  return filtered;
}
// calls live default 12 hours max in redis, or default 1 hour after completion
const MAX_CALL_LIFETIME = process.env.JAMBONES_MAX_CALL_LIFETIME || 12 * 60 * 60;
const MAX_CALL_LIFETIME_AFTER_COMPLETED = process.env.JAMBONES_MAX_CALL_LIFETIME_AFTER_COMPLETED || 1 * 60 * 60;
// an account's call set must outlive every call hash in it, whichever lifetime is longer
const ACCOUNT_CALL_SET_TTL = Math.max(MAX_CALL_LIFETIME, MAX_CALL_LIFETIME_AFTER_COMPLETED);

module.exports = {
  MAX_CALL_LIFETIME,
  MAX_CALL_LIFETIME_AFTER_COMPLETED,
  ACCOUNT_CALL_SET_TTL,
  makeCallKey,
  makeBasicAuthHeader,
  makeAccountCallSetKey,
  accountSidFromCallKey,
  makePatternForQueueScan,
  makePatternForConferenceScan,
  noopLogger,
  filterNullsAndObjects,
  CALL_SET: 'active-call-sids',
  PURGE_CALLS_LOCK_KEY: 'purge-calls-lock'
};
