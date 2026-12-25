import assert from 'assert';
import { MoodDip } from '../../../../../src/strategy/strategies/mood_dip/mood_dip';
import { StrategyExecutor } from '../../../../../src/modules/strategy/v2/typed_backtest';
import { Candlestick } from '../../../../../src/dict/candlestick';

const DAY = 86400;
const today = Math.floor(Date.now() / 1000 / DAY) * DAY;
const isoDate = (daysAgo: number) => new Date((today - daysAgo * DAY) * 1000).toISOString().slice(0, 10);

// 30 quiet candles, a drop below the lower band, a recovery back above it, then back over the middle band
const closes = [...Array.from({ length: 30 }, (_, i) => 100 + (i % 2)), 90, 99, 101];
const candles = closes.map((close, i) => new Candlestick(today + 12 * 3600 + (i - closes.length) * 900, close, close, close, close, 1));

/** A 7 day API response that ends the day before yesterday, oldest first */
function response(values: (number | null)[]) {
  return {
    success: true,
    data: {
      asset: { class: 'crypto', identifier: 'bitcoin', name: 'Bitcoin' },
      kind: 'index',
      days: 7,
      series: values.map((value, i) => ({ date: isoDate(values.length + 1 - i), value }))
    },
    meta: null
  };
}

describe('#MoodDip', () => {
  const realFetch = globalThis.fetch;
  const realKey = process.env.ASSETFEED_API_KEY;
  const realDays = process.env.ASSETFEED_DAYS;
  const realWarn = console.warn;
  let requests: { url: string; headers: any }[];

  function mockApi(body: unknown, status = 200) {
    globalThis.fetch = (async (url: any, init: any) => {
      requests.push({ url: String(url), headers: init.headers });
      return new Response(JSON.stringify(body), { status });
    }) as typeof fetch;
  }

  async function run(asset: string) {
    const executor = new StrategyExecutor({} as any, {} as any, {} as any, {} as any, {} as any, {} as any);
    const rows = await executor.execute(new MoodDip({ asset }), candles);

    return {
      signals: rows.filter(r => r.signal !== undefined).map(r => [r.price, r.signal]),
      debug: rows[rows.length - 2].debug
    };
  }

  beforeEach(() => {
    requests = [];
    process.env.ASSETFEED_API_KEY = 'test-key';
    delete process.env.ASSETFEED_DAYS;
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
    console.warn = realWarn;
    if (realDays === undefined) {
      delete process.env.ASSETFEED_DAYS;
    } else {
      process.env.ASSETFEED_DAYS = realDays;
    }
    if (realKey === undefined) {
      delete process.env.ASSETFEED_API_KEY;
    } else {
      process.env.ASSETFEED_API_KEY = realKey;
    }
  });

  // every test uses its own asset name, as the mood is cached per asset

  it('buys the dip when the mood is fine and closes at the middle band', async () => {
    mockApi(response([50, 52, 48, 55, 60, 58, 56]));

    const { signals, debug } = await run('coin-fine');

    assert.deepEqual(signals, [
      [99, 'long'],
      [101, 'close']
    ]);
    assert.equal(debug.mood, 58);
  });

  it('skips the dip when the mood is bearish', async () => {
    mockApi(response([70, 65, 60, 55, 30, 25, 20]));

    const { signals, debug } = await run('coin-bearish');

    assert.deepEqual(signals, []);
    assert.equal(debug.mood, 25);
    assert.equal(debug.message, 'dip_skipped_mood');
  });

  it('asks once for 7 days of the sentiment index', async () => {
    mockApi(response([50, 52, 48, 55, 60, 58, 56]));

    await run('coin-request');
    await run('coin-request');

    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, 'https://api.assetfeed.com/api/v2/get_chart_data?class=crypto&identifier=coin-request&kind=index&days=7');
    assert.equal(requests[0].headers.Authorization, 'Bearer test-key');
  });

  it('leaves null days out instead of counting them as zero', async () => {
    mockApi(response([20, 20, 20, 20, 60, null, null]));

    const { signals, debug } = await run('coin-nulls');

    assert.equal(debug.mood, 60);
    assert.deepEqual(signals, [
      [99, 'long'],
      [101, 'close']
    ]);
  });

  it('averages around a null day in the middle', async () => {
    mockApi(response([20, 20, 20, 20, 44, null, 48]));

    const { debug } = await run('coin-gap');

    assert.equal(debug.mood, 46);
  });

  it('does not buy when no day has a value', async () => {
    mockApi(response([null, null, null, null, null, null, null]));

    const { signals, debug } = await run('coin-quiet');

    assert.deepEqual(signals, []);
    assert.equal(debug.mood, 'unknown');
    assert.equal(debug.message, 'dip_skipped_no_mood');
  });

  it('ignores yesterday, which a candle could not have known', async () => {
    const body = response([20, 20, 20, 20, 50, 50, 50]);
    body.data.series.push({ date: isoDate(1), value: 0 });
    mockApi(body);

    const { debug } = await run('coin-yesterday');

    assert.equal(debug.mood, 50);
  });

  it('does not buy and does not call the API without a key', async () => {
    delete process.env.ASSETFEED_API_KEY;
    mockApi(response([50, 52, 48, 55, 60, 58, 56]));

    const { signals, debug } = await run('coin-nokey');

    assert.deepEqual(signals, []);
    assert.equal(requests.length, 0);
    assert.equal(debug.mood_error, 'ASSETFEED_API_KEY is not set');
  });

  it('does not buy and reports the reason when the API refuses', async () => {
    mockApi({ success: false }, 500);

    const { signals, debug } = await run('coin-refused');

    assert.deepEqual(signals, []);
    assert.equal(debug.mood_error, 'AssetFeed request failed: 500');
  });

  const refusals: [number, string | undefined, RegExp][] = [
    [401, 'invalid_api_key', /key was not accepted, check ASSETFEED_API_KEY/],
    [403, 'tier_restricted', /set ASSETFEED_DAYS to 7 or fewer/],
    [403, undefined, /this request was refused for this key/],
    [429, 'credits_exhausted', /this key has no requests left for now/],
    [429, 'insufficient_credits', /this key has no requests left for now/],
    [429, 'rate_limited', /this key has no requests left for now/],
    [429, 'too_many_invalid_keys', /key was not accepted/]
  ];

  refusals.forEach(([status, code, expected], i) => {
    it(`says what to do when the API answers ${status} ${code ?? ''}`, async () => {
      const warnings: string[] = [];
      console.warn = (message: string) => warnings.push(message);
      mockApi(code ? { success: false, error: { code } } : { error: 'account_blocked' }, status);

      const { signals, debug } = await run(`coin-code-${i}`);
      await run(`coin-code-${i}`);

      assert.deepEqual(signals, []);
      assert.match(String(debug.mood_error), expected);
      assert.equal(warnings.length, 1);
      assert.match(warnings[0], expected);
    });
  });

  it('asks for as many days as ASSETFEED_DAYS says', async () => {
    process.env.ASSETFEED_DAYS = '90';
    mockApi(response([50, 52, 48, 55, 60, 58, 56]));

    await run('coin-days');

    assert.ok(requests[0].url.endsWith('days=90'));
  });

  it('reports an unsupported ASSETFEED_DAYS without calling the API', async () => {
    process.env.ASSETFEED_DAYS = '10';
    console.warn = () => {};
    mockApi(response([50, 52, 48, 55, 60, 58, 56]));

    const { debug } = await run('coin-baddays');

    assert.equal(requests.length, 0);
    assert.match(String(debug.mood_error), /ASSETFEED_DAYS must be one of/);
  });
});
