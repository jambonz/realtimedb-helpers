const {makeAccountCallSetKey, CALL_SET, noopLogger} = require('./utils');
const debug = require('debug')('jambonz:realtimedb-helpers');

// call hashes fetched per pipelined round trip
const PAGE_SIZE = 500;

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
    // the account's own set: cost scales with its calls, not the platform's
    const accountSet = makeAccountCallSetKey(accountSid);
    const keys = await client.zrange(accountSet, 0, -1);
    debug(`listCallInfo: ${keys.length} members in ${accountSet}`);

    const calls = [];
    const dead = [];
    for (let i = 0; i < keys.length; i += PAGE_SIZE) {
      const page = keys.slice(i, i + PAGE_SIZE);
      const pipeline = client.pipeline();
      page.forEach((key) => pipeline.hgetall(key));
      const results = await pipeline.exec();

      results.forEach(([err, call], idx) => {
        if (err) {
          logger.error(err, `listCallInfo: error retrieving ${page[idx]}`);
          return;
        }
        /* ioredis returns {} for a missing key: the call's hash has expired or been deleted */
        if (!call || Object.keys(call).length === 0) {
          dead.push(page[idx]);
          return;
        }
        if (direction && direction !== call.direction) return;
        if (from && from !== call.from) return;
        if (to && to !== call.to) return;
        if (callStatus && callStatus !== call.callStatus) return;
        calls.push(call);
      });
    }
    if (dead.length) {
      // best-effort cleanup: a failure here must not lose the listing
      try {
        await client
          .multi()
          .zrem(accountSet, dead)
          .zrem(CALL_SET, dead)
          .exec();
      } catch (err) {
        logger.error(err, `listCallInfo: error removing ${dead.length} expired calls`);
      }
    }

    debug(`listCallInfo retrieved ${calls.length} calls`);
    logger.debug(`listCallInfo retrieved ${calls.length} calls`);
    return calls;
  } catch (err) {
    debug(err, `listCallInfo: Error retrieving calls for account sid ${accountSid}`);
    logger.error(err, `listCallInfo: Error retrieving calls for account sid ${accountSid}`);
  }
}

module.exports = listCallInfo;
