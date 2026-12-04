const {makePatternForCallScan, CALL_SET, noopLogger} = require('./utils');
const debug = require('debug')('jambonz:realtimedb-helpers');

// members examined per ZSCAN round trip (same as purgeCalls); the default of 10 costs a round trip per 10 calls
const SCAN_COUNT = 500;

async function listCallInfo(client, logger, opts) {
  logger = logger || noopLogger;
  let accountSid, direction, from, to, callStatus;
  if (typeof opts === 'string') {
    // old logic
    accountSid = opts;
  } else {
    accountSid = opts.accountSid;
    direction = opts.direction;
    from = opts.from;
    to = opts.to;
    callStatus = opts.callStatus;
  }
  try {
    const pattern = makePatternForCallScan(accountSid);
    const calls = [];
    // ZSCAN may return the same member more than once across iterations; only report each call once
    const seen = new Set();

    debug(`listCallInfo: scanning with match ${pattern}`);
    async function scan(cursor) {
      try {
        const res = await client.zscan(CALL_SET, cursor, 'MATCH', pattern, 'COUNT', SCAN_COUNT);
        const keys = [];
        for (let i = 0; i < res[1].length; i += 2) {
          const key = res[1][i];
          if (seen.has(key)) continue;
          seen.add(key);
          keys.push(key);
        }
        if (keys.length === 0) return res[0];

        /* one round trip for the whole page */
        const pipeline = client.pipeline();
        keys.forEach((key) => pipeline.hgetall(key));
        const results = await pipeline.exec();

        const dead = [];
        results.forEach(([err, call], idx) => {
          if (err) {
            logger.error(err, `listCallInfo: error retrieving ${keys[idx]}`);
            return;
          }
          /* ioredis returns {} for a missing key: the call's hash has expired or been deleted */
          if (!call || Object.keys(call).length === 0) {
            dead.push(keys[idx]);
            return;
          }
          if (direction && direction !== call.direction) return;
          if (from && from !== call.from) return;
          if (to && to !== call.to) return;
          if (callStatus && callStatus !== call.callStatus) return;
          calls.push(call);
        });
        if (dead.length) await client.zrem(CALL_SET, dead);

        return res[0];  // return updated cursor
      } catch (err) {
        logger.error(err, 'Error scanning sorted call set');
        return '0';
      }
    }

    let cursor = '0';
    do {
      cursor = await scan(cursor);
    } while ('0' !== cursor);

    debug(`listCallInfo retrieved ${calls.length} calls`);
    logger.debug(`listCallInfo retrieved ${calls.length} calls`);
    return calls;
  } catch (err) {
    debug(err, `listCallInfo: Error retrieving calls for account sid ${accountSid}`);
    logger.error(err, `listCallInfo: Error retrieving calls for account sid ${accountSid}`);
  }
}

module.exports = listCallInfo;
