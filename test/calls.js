const test = require('tape').test ;
const config = require('config');
const opts = config.get('redis');

function sleep(secs) {
  return new Promise((resolve) => {
    setTimeout(resolve, secs * 1000);
  });
}

process.on('unhandledRejection', (reason, p) => {
  console.log('Unhandled Rejection at: Promise', p, 'reason:', reason);
});

test('calls tests', async(t) => {
  const fn = require('..');
  const {updateCallStatus, retrieveCall, deleteCall, listCalls, purgeCalls, client, addKey, getCallCount} = fn(opts);

  //wait 1 sec for connection
  //await sleep(1); 

  try {
    let status = await updateCallStatus({
      callId: 'xxxx',
      sipStatus: 100,
      callStatus: 'Trying'
    }, 'http://127.0.0.1:3000');
    t.ok(!status, 'fails to add new call when callSid is missing');

    status = await updateCallStatus({
      callSid: 'callSid-1',
      callId: 'xxxx',
      sipStatus: 100,
      callStatus: 'Trying'
    }, 'http://127.0.0.1:3000');
    t.ok(!status, 'fails to add new call when accountSid is missing');

    status = await updateCallStatus({
      callSid: 'callSid-1',
      sipStatus: 100,
      callStatus: 'Trying'
    }, 'http://127.0.0.1:3000');
    t.ok(!status, 'fails to add new call when callId is missing');

    status = await updateCallStatus({
      callSid: 'callSid-1',
      callId: 'xxxx',
      callStatus: 'Trying'
    }, 'http://127.0.0.1:3000');
    t.ok(!status, 'fails to add new call when sipStatus is missing');

    status = await updateCallStatus({
      callSid: 'callSid-1',
      callId: 'xxxx',
      sipStatus: 100
    }, 'http://127.0.0.1:3000');
    t.ok(!status, 'fails to add new call when callStatus is missing');

    status = await updateCallStatus({
      callSid: 'callSid-1',
      callId: 'xxxx',
      sipStatus: 100,
      callStatus: 'foobar'
    }, 'http://127.0.0.1:3000');
    t.ok(!status, 'fails to add new call when callStatus is invalid');

    status = await updateCallStatus({
      callSid: 'callSid-1',
      callId: 'xxxx',
      sipStatus: 100,
      callStatus: 'trying'
    });
    t.ok(!status, 'fails to add new call when serviceUrl is not provided');

    status = await updateCallStatus({
      callSid: 'callSid-1',
      accountSid: 'account-1',
      callId: 'xxxx',
      sipStatus: 100,
      callStatus: 'trying'
    }, 'http://127.0.0.1:3000');
    t.ok(status, 'successfully adds new call when status is 100 Trying');

    status = await updateCallStatus({
      callSid: 'callSid-2',
      accountSid: 'account-1',
      applicationSid: null,
      callId: 'xxxx',
      sipStatus: 100,
      callStatus: 'trying'
    }, 'http://127.0.0.1:3000');
    t.ok(status, 'successfully adds second new call');

    status = await updateCallStatus({
      callSid: 'callSid-3',
      accountSid: 'account-1',
      direction: 'inbound',
      from: '111',
      to: '222',
      applicationSid: null,
      callId: 'xxxx',
      sipStatus: 100,
      callStatus: 'completed'
    }, 'http://127.0.0.1:3000');
    t.ok(status, 'successfully adds third new call');

    let callInfo = await retrieveCall('account-1', 'callSid-1');
    t.ok(callInfo.callId === 'xxxx', 'successfully retrieves call');

    callInfo = await retrieveCall('account-1', 'callSid-2');
    t.ok(callInfo.callId === 'xxxx', 'successfully retrieves second call');

    callInfo = await retrieveCall('account-1', 'callSid-X');
    t.ok(!callInfo, 'fails to retrieve unknown call');

    let calls = await listCalls('account-1');
    t.ok(calls.length === 3, 'successfully listed all calls');

    calls = await listCalls({ accountSid: 'account-1' });
    t.ok(calls.length === 3, 'successfully listed all calls with opts');

    calls = await listCalls({ accountSid: 'account-1', callStatus: 'completed' });
    t.ok(calls.length === 1, 'successfully listed filtered completed calls');

    calls = await listCalls({ accountSid: 'account-1', from: '111' });
    t.ok(calls.length === 1, 'successfully listed filtered calls from "111"');

    calls = await listCalls({ accountSid: 'account-1', to: '222' });
    t.ok(calls.length === 1, 'successfully listed filtered calls to "222"');

    calls = await listCalls({ accountSid: 'account-1', direction: 'inbound' });
    t.ok(calls.length === 1, 'successfully listed filtered inbound calls');

    let result = await deleteCall('account-1', 'callSid-2');
    t.ok(result === true, 'successfully deleted callSid-2');
  
    result = await deleteCall('account-1', 'callSid-2');
    t.ok(result === false, 'failed to delete non-existent call sid');

    let count = await purgeCalls();
    t.ok(count === 0, 'no calls purged');

    // force age out by removing key
    count = await client.del(`call:account-1:callSid-3`);
    t.ok(count === 1, 'forced call 3 to age out');

    count = await purgeCalls();
    t.ok(count === 1, '1 call purged');

    // TTL must follow callStatus: an answered (200) call is still live and keeps the full lifetime
    status = await updateCallStatus({
      callSid: 'callSid-1',
      accountSid: 'account-1',
      callId: 'xxxx',
      sipStatus: 200,
      callStatus: 'in-progress'
    }, 'http://127.0.0.1:3000');
    let ttl = await client.ttl('call:account-1:callSid-1');
    t.ok(status && ttl > 60 * 60, `answered call keeps full lifetime TTL (ttl=${ttl})`);

    status = await updateCallStatus({
      callSid: 'callSid-1',
      accountSid: 'account-1',
      callId: 'xxxx',
      sipStatus: 200,
      callStatus: 'completed'
    }, 'http://127.0.0.1:3000');
    ttl = await client.ttl('call:account-1:callSid-1');
    t.ok(status && ttl > 0 && ttl <= 60 * 60, `completed call gets after-completed TTL (ttl=${ttl})`);

    status = await updateCallStatus({
      callSid: 'callSid-2',
      accountSid: 'account-1',
      callId: 'xxxx',
      sipStatus: 486,
      callStatus: 'busy'
    }, 'http://127.0.0.1:3000');
    ttl = await client.ttl('call:account-1:callSid-2');
    t.ok(status && ttl > 0 && ttl <= 60 * 60, `busy call gets after-completed TTL (ttl=${ttl})`);


    await client.flushall();

    for( let i = 0; i < 1000; i++) {
      await updateCallStatus({
        callSid: `callSid-${i}`,
        accountSid: 'account-1',
        callId: 'xxxx',
        sipStatus: 100,
        callStatus: 'trying'
      }, 'http://127.0.0.1:3000');
    }
    t.pass('successfully added 1,000 calls');

    count = await purgeCalls();
    t.ok(count === 0, 'no calls purged');
  
    /* commenting out for now, as it's not clear how to test this given the race condition where the first purge finishes before the second purge is called */
    //const [res1, res2] = await Promise.all([purgeCalls(), new Promise(resolve => setTimeout(resolve, 10)).then(() => purgeCalls())]);
    //t.ok(res1 === 0 && res2 == undefined, 'successfully handle simultaneous purgeCalls run');

    calls = await listCalls('account-1');
    t.ok(calls.length === 1000, 'successfully retrieved all 1,000 calls');

    /* a call whose hash expired before purgeCalls ran: not listed, and dropped from the call set */
    await client.del('call:account-1:callSid-7');
    calls = await listCalls('account-1');
    t.ok(calls.length === 999 && calls.every((c) => c.callSid),
      'a call whose hash has expired is not listed as an empty entry');
    const stale = await client.zscore('active-call-sids', 'call:account-1:callSid-7');
    t.ok(stale === null, 'listing removes the expired call from the call set');
    t.ok(await client.zscore('active-call-sids:account-1', 'call:account-1:callSid-7') === null,
      'listing removes the expired call from the account call set');

    /* listing reads only the account's own set */
    await updateCallStatus({
      callSid: 'other-1',
      accountSid: 'account-2',
      callId: 'xxxx',
      sipStatus: 100,
      callStatus: 'trying'
    }, 'http://127.0.0.1:3000');
    calls = await listCalls('account-2');
    t.ok(calls.length === 1 && calls[0].callSid === 'other-1', 'an account lists only its own calls');
    t.ok(await client.zcard('active-call-sids:account-1') === 999, 'account set holds only that account\'s calls');
    ttl = await client.ttl('active-call-sids:account-2');
    t.ok(ttl > 60 * 60, `account call set gets the call lifetime TTL (ttl=${ttl})`);

    result = await deleteCall('account-2', 'other-1');
    t.ok(result === true && await client.zscore('active-call-sids:account-2', 'call:account-2:other-1') === null,
      'deleteCall removes the call from the account call set');

    /* a call written by an older release (CALL_SET only) is backfilled into its account set by purgeCalls */
    await client.multi()
      .hmset('call:account-3:old-1', {callSid: 'old-1', accountSid: 'account-3', callStatus: 'trying'})
      .expire('call:account-3:old-1', 60)
      .zadd('active-call-sids', 12345, 'call:account-3:old-1')
      .exec();
    calls = await listCalls('account-3');
    t.ok(calls.length === 0, 'a call in CALL_SET only is not listed before purgeCalls');
    count = await purgeCalls();
    t.ok(count === 0, 'backfill purges nothing');
    calls = await listCalls('account-3');
    t.ok(calls.length === 1 && calls[0].callSid === 'old-1', 'purgeCalls backfills the account call set');
    t.ok(await client.zscore('active-call-sids:account-3', 'call:account-3:old-1') === '12345',
      'backfill keeps the call\'s original score');

    /* purgeCalls removes a dead call from its account set as well as CALL_SET */
    await client.del('call:account-3:old-1');
    count = await purgeCalls();
    t.ok(count === 1, 'purgeCalls purges the dead call');
    t.ok(await client.exists('active-call-sids:account-3') === 0, 'purgeCalls removes the dead call from its account set');

    await addKey('incalls:account:account-1', '5')
    let callCount = await getCallCount('account-1')
    t.ok((callCount.inbound == 5 && callCount.outbound == 0), 'successfully listed call counts')


    await client.flushall();

    t.end();

  }
  catch (err) {
    console.error(err);
    t.end(err);
  }
  client.quit();
});


test('listCallInfo keeps the listing when expired-call cleanup fails', async(t) => {
  const listCallInfo = require('../lib/list-calls');
  const live = {callSid: 'live-1', accountSid: 'acct'};
  const fakeClient = {
    zrange: async() => ['call:acct:live-1', 'call:acct:gone-1'],
    pipeline: () => {
      const p = {hgetall: () => p, exec: async() => [[null, live], [null, {}]]};
      return p;
    },
    multi: () => {
      const m = {zrem: () => m, exec: async() => { throw new Error('READONLY'); }};
      return m;
    }
  };
  const calls = await listCallInfo(fakeClient, null, {accountSid: 'acct'});
  t.deepEqual(calls, [live], 'returns the live call despite the cleanup error');
  t.end();
});

test('account call set TTL covers the longer call lifetime', (t) => {
  const {execFileSync} = require('child_process');
  const ttl = execFileSync(process.execPath, ['-e', 'console.log(require("./lib/utils").ACCOUNT_CALL_SET_TTL)'], {
    env: {...process.env, JAMBONES_MAX_CALL_LIFETIME: '60', JAMBONES_MAX_CALL_LIFETIME_AFTER_COMPLETED: '120'}
  }).toString().trim();
  t.equal(ttl, '120', 'uses MAX_CALL_LIFETIME_AFTER_COMPLETED when it is longer');
  t.end();
});
