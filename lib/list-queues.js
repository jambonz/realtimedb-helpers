const {makePatternForQueueScan, noopLogger} = require('./utils');
const debug = require('debug')('jambonz:realtimedb-helpers');

/* SCAN walks the whole keyspace, not just queues: with the default COUNT of 10 a Redis holding
   100k keys costs 10k round trips per listing */
const SCAN_COUNT = 1000;

const scan = async(client, logger, cursor, pattern) => {
  try {
    const res = await client.scan(cursor, 'MATCH', pattern, 'COUNT', SCAN_COUNT);
    debug(`scanned pattern ${pattern} cursor ${cursor} result: ${JSON.stringify(res)}`);
    return {next: res[0], matches: res[1]};  // return updated cursor
  } catch (err) {
    logger.error(err, 'Error scanning queues');
    return {next: '0'};
  }
};

async function listQueues(client, logger, accountSid, glob) {
  logger = logger || noopLogger;
  let cursor = '0';
  const pattern = makePatternForQueueScan(accountSid, glob);
  // SCAN may return the same key more than once across iterations; only report each queue once
  const queues = new Set();
  try {
    debug(`listQueues: scanning with match ${pattern}`);
    do {
      const {next, matches} = await scan(client, logger, cursor, pattern);
      matches.forEach((q) => queues.add(q));
      cursor = next;
    } while ('0' !== cursor);

    debug(`listQueues retrieved ${queues.size} queues`);
    logger.debug(`listQueues retrieved ${queues.size} queues`);

    const arr = [...queues].map((q) => {
      return new Promise((resolve, reject) => {
        const arr = /^queue:.*:(.*)$/.exec(q);
        if (!arr) return reject(`invalid queue name: ${q}`);
        client.llen(q)
          .then((length) => resolve({name: arr[1], length}))
          .catch((err) => reject(err));
      });
    });

    return await Promise.all(arr);
  } catch (err) {
    debug(err, `listQueues: Error retrieving queues for account sid ${accountSid}`);
    logger.error(err, `listQueues: Error retrieving queues for account sid ${accountSid}`);
  }
}

module.exports = listQueues;
