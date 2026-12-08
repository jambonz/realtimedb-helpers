const {
  CALL_SET,
  PURGE_CALLS_LOCK_KEY,
  ACCOUNT_CALL_SET_TTL,
  makeAccountCallSetKey,
  accountSidFromCallKey,
  noopLogger
} = require('./utils');
const debug = require('debug')('jambonz:realtimedb-helpers');

/**
 *  Drop dead members of CALL_SET from it and their account set; re-add live ones to their account set,
 *  which backfills calls written by a release without account sets.
 */
async function purgeCalls(client, logger) {
  logger = logger || noopLogger;
  let purgedCount = 0;
  try {
    // set run lock
    const result = await client.set(PURGE_CALLS_LOCK_KEY, 'locked', 'NX', 'EX', 1 * 60);
    if (!result) {
      return;
    }
    const count = await client.zcard(CALL_SET);
    debug(`purgeCalls: scanning ${count} members of active call set`);
    logger.info(`purgeCalls: scanning ${count} members of active call set`);

    async function scan(cursor) {
      try {
        const res = await client.zscan([CALL_SET, cursor, 'COUNT', 500]);
        const keys = [];
        const scores = [];
        for (let i = 0; i < res[1].length; i += 2) {
          keys.push(res[1][i]);
          scores.push(res[1][i + 1]);
        }

        if (keys.length) {
          // Pipeline EXISTS checks - single round-trip for entire batch
          const pipeline = client.pipeline();
          keys.forEach((key) => pipeline.exists(key));
          const results = await pipeline.exec();

          const dead = [];
          const sync = client.pipeline();
          results.forEach((result, idx) => {
            // result is [err, value] - value is 0 if key doesn't exist
            if (result[0]) return;
            const accountSet = makeAccountCallSetKey(accountSidFromCallKey(keys[idx]));
            if (!result[1]) {
              dead.push(keys[idx]);
              sync.zrem(accountSet, keys[idx]);
            }
            else {
              sync.zadd(accountSet, scores[idx], keys[idx]);
              sync.expire(accountSet, ACCOUNT_CALL_SET_TTL);
            }
          });

          if (dead.length) {
            debug(`purgeCalls: removing ${dead.length} dead keys from batch of ${keys.length}`);
            sync.zrem(CALL_SET, dead);
            purgedCount += dead.length;
          }
          if (sync.length) {
            const synced = await sync.exec();
            const failed = synced.filter(([err]) => err);
            if (failed.length) logger.error(failed[0][0], `purgeCalls: ${failed.length} set updates failed`);
          }
        }
        return res[0];  // return updated cursor
      } catch (err) {
        logger.error(err, 'Error scanning sorted call set');
        debug(err, 'Error scanning sorted call set');
        return '0';
      }
    }

    let cursor = '0';
    do {
      cursor = await scan(cursor);
    } while ('0' !== cursor);
    await client.del(PURGE_CALLS_LOCK_KEY);
  } catch (err) {
    debug(err, 'purgeCalls: Error');
    logger.error(err, 'purgeCalls: Error');
  }
  logger.info(`purgeCalls: purged ${purgedCount} from active call set`);
  return purgedCount;
}

module.exports = purgeCalls;
