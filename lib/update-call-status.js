const {
  makeCallKey,
  makeAccountCallSetKey,
  noopLogger,
  filterNullsAndObjects,
  CALL_SET,
  MAX_CALL_LIFETIME,
  MAX_CALL_LIFETIME_AFTER_COMPLETED,
  ACCOUNT_CALL_SET_TTL
} = require('./utils');
const debug = require('debug')('jambonz:realtimedb-helpers');
const assert = require('assert');
// call states after which the call is over and the record only needs to linger briefly
const TERMINAL_CALL_STATUSES = ['completed', 'failed', 'busy', 'no-answer'];

// duck-type checking
function validateCallInfo(callInfo, serviceUrl) {
  assert(callInfo.callSid);
  assert(callInfo.callId);
  assert(callInfo.sipStatus);
  assert(callInfo.accountSid);
  assert([
    'trying',
    'ringing',
    'early-media',
    'in-progress',
    'completed',
    'failed',
    'busy',
    'no-answer',
    'queued'
  ].includes(callInfo.callStatus));
}
async function updateCallStatus(client, logger, callInfo, serviceUrl) {
  logger = logger || noopLogger;
  debug({callInfo, serviceUrl}, 'updateCallStatus');
  try {
    validateCallInfo(callInfo, serviceUrl);
    const {accountSid, callSid} = callInfo;
    const key = makeCallKey(accountSid, callSid);
    /**
     * Key the TTL on callStatus, not sipStatus: an answered call has sipStatus 200 but is still live,
     * and must keep the full lifetime or the record expires mid-call and the REST API returns 404.
     */
    const expires = TERMINAL_CALL_STATUSES.includes(callInfo.callStatus) ?
      MAX_CALL_LIFETIME_AFTER_COMPLETED : MAX_CALL_LIFETIME;
    const obj = callInfo.sipStatus === 100 ? Object.assign({serviceUrl}, callInfo) : callInfo;

    // remove null values
    const filtered = filterNullsAndObjects(obj);

    debug({call: filtered}, `updateCallStatus setting with key: ${key}`);

    // new calls go into the platform set (walked by purgeCalls) and the account set (read by listCalls)
    const accountSet = makeAccountCallSetKey(accountSid);
    const multi = await client
      .multi()
      .hmset(key, filtered)
      .expire(key, expires);

    if (callInfo.sipStatus === 100) {
      const score = Date.now();
      debug(`setting score for ${key} to ${score}`);
      multi
        .zadd(CALL_SET, score, key)
        .zadd(accountSet, score, key);
    }
    multi.expire(accountSet, ACCOUNT_CALL_SET_TTL);
    const result = await multi.exec();
    debug({filtered}, `updateCallStatus result: ${result}`);
    if (result[0][1] !== 'OK') logger.info({filtered, callInfo, key}, `updateCallStatus result: ${result}`);
    return result[0][1] === 'OK';
  } catch (err) {
    debug(err, `Error adding call ${callInfo.callSid}`);
    logger.error(err, `Error adding call ${callInfo.callSid}`);
    return false;
  }
}

module.exports = updateCallStatus;
