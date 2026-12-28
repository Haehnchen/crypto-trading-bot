import assert from 'assert';
import fs from 'fs';
import * as path from 'path';
import { indicators, sourceCandle, Candlestick, Indicator } from '../../src/utils/indicators';

/**
 * Test fixture: BTC/USD 5m candles
 *
 * IMPORTANT: This fixture is in DESC order (newest first)
 * Indicators expect ASC order (oldest first)
 * Tests must reverse the data before use
 */
function createCandleFixtures(): Candlestick[] {
  return JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/xbt-usd-5m.json'), 'utf8'));
}

/**
 * Convert DESC candles to ASC order (oldest first)
 * This is what indicators expect
 */
function toAscOrder(candles: Candlestick[]): Candlestick[] {
  return candles.slice().reverse();
}

/**
 * Get close prices from candles (ASC order)
 */
function getClosePrices(candles: Candlestick[]): number[] {
  return candles.map(c => c.close);
}

describe('#indicators', () => {
  let candles: Candlestick[];
  let candlesAsc: Candlestick[];
  let closePrices: number[];

  beforeEach(() => {
    candles = createCandleFixtures();
    candlesAsc = toAscOrder(candles);
    closePrices = getClosePrices(candlesAsc);
  });

  describe('candle ordering', () => {
    it('fixture is DESC order (newest first)', () => {
      assert.equal(candles[0].time > candles[1].time, true, 'Fixture should be DESC order');
    });

    it('ASC conversion works correctly', () => {
      assert.equal(candlesAsc[0].time < candlesAsc[1].time, true, 'ASC order: oldest first');
      assert.equal(candlesAsc[0].time, 1532996700, 'First candle should be oldest (2018-07-31T00:25:00)');
    });

    it('indicators receive correct order validation', () => {
      // This would throw if we passed DESC order to createIndicatorsLookback
      // But we test indicators directly here, so we document the expectation
      assert.equal(candlesAsc[0].time < candlesAsc[candlesAsc.length - 1].time, true);
    });
  });

  describe('sma', () => {
    it('calculates simple moving average', async () => {
      const result = await indicators.sma(closePrices, { key: 'sma', indicator: 'sma', options: { length: 14 } });
      assert.equal(result.sma.length > 0, true);
      assert.equal(typeof result.sma[0], 'number');
    });

    it('returns correct number of values', async () => {
      const result = await indicators.sma(closePrices, { key: 'sma', indicator: 'sma', options: { length: 14 } });
      // SMA 14 produces length - 14 + 1 values
      assert.equal(result.sma.length, closePrices.length - 14 + 1);
    });
  });

  describe('ema', () => {
    it('calculates exponential moving average', async () => {
      const result = await indicators.ema(closePrices, { key: 'ema', indicator: 'ema', options: { length: 14 } });
      assert.equal(result.ema.length > 0, true);
      assert.equal(typeof result.ema[0], 'number');
    });
  });

  describe('rsi', () => {
    it('calculates relative strength index', async () => {
      const result = await indicators.rsi(closePrices, { key: 'rsi', indicator: 'rsi', options: { length: 14 } });
      assert.equal(result.rsi.length > 0, true);
      assert.equal(typeof result.rsi[0], 'number');
      // RSI should be between 0 and 100
      assert.equal(result.rsi[0] >= 0 && result.rsi[0] <= 100, true, `RSI should be 0-100, got ${result.rsi[0]}`);
    });
  });

  describe('bb (bollinger bands)', () => {
    it('calculates bollinger bands with upper, middle, lower, width', async () => {
      const result = await indicators.bb(closePrices, { key: 'bb', indicator: 'bb', options: { length: 20, stddev: 2 } });
      assert.equal(result.bb.length > 0, true);

      const firstResult = result.bb[0] as any;
      assert.equal('upper' in firstResult, true, 'Should have upper');
      assert.equal('middle' in firstResult, true, 'Should have middle');
      assert.equal('lower' in firstResult, true, 'Should have lower');
      assert.equal('width' in firstResult, true, 'Should have width');

      assert.equal(firstResult.lower < firstResult.middle, true, 'lower < middle');
      assert.equal(firstResult.middle < firstResult.upper, true, 'middle < upper');
      assert.equal(firstResult.width > 0, true, 'width > 0');
    });
  });

  describe('macd', () => {
    it('calculates MACD with macd, signal, histogram', async () => {
      const result = await indicators.macd(closePrices, {
        key: 'macd',
        indicator: 'macd',
        options: { fast_length: 12, slow_length: 26, signal_length: 9 }
      });
      assert.equal(result.macd.length > 0, true);

      const firstResult = result.macd[0] as any;
      assert.equal('macd' in firstResult, true, 'Should have macd');
      assert.equal('signal' in firstResult, true, 'Should have signal');
      assert.equal('histogram' in firstResult, true, 'Should have histogram');
    });
  });

  describe('atr', () => {
    it('calculates average true range from candles', async () => {
      const result = await indicators.atr(candlesAsc, { key: 'atr', indicator: 'atr', options: { length: 14 } });
      assert.equal(result.atr.length > 0, true);
      assert.equal(result.atr[0]! > 0, true, 'ATR should be positive');
    });
  });

  describe('stoch', () => {
    it('calculates stochastic oscillator with k and d', async () => {
      const result = await indicators.stoch(candlesAsc, { key: 'stoch', indicator: 'stoch' });
      assert.equal(result.stoch.length > 0, true);

      const firstResult = result.stoch[0] as any;
      assert.equal('stoch_k' in firstResult, true, 'Should have stoch_k');
      assert.equal('stoch_d' in firstResult, true, 'Should have stoch_d');
      // Stochastic should be between 0 and 100
      assert.equal(firstResult.stoch_k >= 0 && firstResult.stoch_k <= 100, true);
    });
  });

  describe('hma (hull moving average)', () => {
    it('calculates HMA from candles (default: close)', async () => {
      const result = await indicators.hma(candlesAsc, { key: 'hma', indicator: 'hma', options: { length: 9 } });
      assert.equal(result.hma.length > 0, true);
      assert.equal(typeof result.hma[0], 'number');
      assert.equal(result.hma[0]! > 0, true, 'HMA should be positive for price data');
    });

    it('calculates HMA from low source', async () => {
      const result = await indicators.hma(candlesAsc, {
        key: 'hma',
        indicator: 'hma',
        options: { length: 9, source: 'low' }
      });
      assert.equal(result.hma.length > 0, true);
      assert.equal(result.hma[0]! > 0, true);
    });
  });

  describe('wma', () => {
    it('calculates weighted moving average', async () => {
      const result = await indicators.wma(closePrices, { key: 'wma', indicator: 'wma', options: { length: 9 } });
      assert.equal(result.wma.length > 0, true);
      assert.equal(typeof result.wma[0], 'number');
    });
  });

  describe('dema', () => {
    it('calculates double exponential moving average', async () => {
      const result = await indicators.dema(closePrices, { key: 'dema', indicator: 'dema', options: { length: 9 } });
      assert.equal(result.dema.length > 0, true);
      assert.equal(typeof result.dema[0], 'number');
    });
  });

  describe('tema', () => {
    it('calculates triple exponential moving average', async () => {
      const result = await indicators.tema(closePrices, { key: 'tema', indicator: 'tema', options: { length: 9 } });
      assert.equal(result.tema.length > 0, true);
      assert.equal(typeof result.tema[0], 'number');
    });
  });

  describe('trima', () => {
    it('calculates triangular moving average', async () => {
      const result = await indicators.trima(closePrices, { key: 'trima', indicator: 'trima', options: { length: 9 } });
      assert.equal(result.trima.length > 0, true);
      assert.equal(typeof result.trima[0], 'number');
    });
  });

  describe('kama', () => {
    it('calculates Kaufman adaptive moving average', async () => {
      const result = await indicators.kama(closePrices, { key: 'kama', indicator: 'kama', options: { length: 9 } });
      assert.equal(result.kama.length > 0, true);
      assert.equal(typeof result.kama[0], 'number');
    });
  });

  describe('vwma', () => {
    it('calculates volume weighted moving average from candles', async () => {
      const result = await indicators.vwma(candlesAsc, { key: 'vwma', indicator: 'vwma', options: { length: 20 } });
      assert.equal(result.vwma.length > 0, true);
      assert.equal(result.vwma[0]! > 0, true, 'VWMA should be positive');
    });
  });

  describe('roc', () => {
    it('calculates rate of change', async () => {
      const result = await indicators.roc(closePrices, { key: 'roc', indicator: 'roc', options: { length: 14 } });
      assert.equal(result.roc.length > 0, true);
      assert.equal(typeof result.roc[0], 'number');
    });
  });

  describe('mfi', () => {
    it('calculates money flow index from candles', async () => {
      const result = await indicators.mfi(candlesAsc, { key: 'mfi', indicator: 'mfi', options: { length: 14 } });
      assert.equal(result.mfi.length > 0, true);
      assert.equal(typeof result.mfi[0], 'number');
      // MFI should be between 0 and 100
      assert.equal(result.mfi[0]! >= 0 && result.mfi[0]! <= 100, true);
    });
  });

  describe('adx', () => {
    it('calculates average directional index from candles', async () => {
      const result = await indicators.adx(candlesAsc, { key: 'adx', indicator: 'adx', options: { length: 14 } });
      assert.equal(result.adx.length > 0, true);
      assert.equal(result.adx[0]! > 0, true, 'ADX should be positive');
      // ADX should be between 0 and 100
      assert.equal(result.adx[0]! <= 100, true);
    });
  });

  describe('cci', () => {
    it('calculates commodity channel index from candles', async () => {
      const result = await indicators.cci(candlesAsc, { key: 'cci', indicator: 'cci', options: { length: 20 } });
      assert.equal(result.cci.length > 0, true);
      assert.equal(typeof result.cci[0], 'number');
    });
  });

  describe('obv', () => {
    it('calculates on balance volume from candles', async () => {
      const result = await indicators.obv(candlesAsc, { key: 'obv', indicator: 'obv' });
      assert.equal(result.obv.length > 0, true);
      assert.equal(typeof result.obv[0], 'number');
    });
  });

  describe('ao', () => {
    it('calculates awesome oscillator from candles', async () => {
      const result = await indicators.ao(candlesAsc, { key: 'ao', indicator: 'ao' });
      assert.equal(result.ao.length > 0, true);
      assert.equal(typeof result.ao[0], 'number');
    });
  });

  // talib-based indicators
  describe('macd_ext', () => {
    it('calculates extended MACD with different MA types', async () => {
      const result = await indicators.macd_ext(closePrices, {
        key: 'macd_ext',
        indicator: 'macd_ext',
        options: { fast_period: 12, slow_period: 26, signal_period: 9 }
      });
      assert.equal(result.macd_ext.length > 0, true);

      const firstResult = result.macd_ext[0] as any;
      assert.equal('macd' in firstResult, true);
      assert.equal('signal' in firstResult, true);
      assert.equal('histogram' in firstResult, true);
    });
  });

  describe('bb_talib', () => {
    it('calculates bollinger bands using talib', async () => {
      const result = await indicators.bb_talib(closePrices, {
        key: 'bb_talib',
        indicator: 'bb_talib',
        options: { length: 20, stddev: 2 }
      });
      assert.equal(result.bb_talib.length > 0, true);

      const firstResult = result.bb_talib[0] as any;
      assert.equal('upper' in firstResult, true);
      assert.equal('middle' in firstResult, true);
      assert.equal('lower' in firstResult, true);
      assert.equal('width' in firstResult, true);
    });
  });

  describe('values', () => {
    // Number of values and the last one, recorded from the fixture with talib 2.0.6
    const expected: [string, Record<string, unknown>, number, number | Record<string, number>][] = [
      ['wma', {}, 482, 7554.61111111],
      ['wma', { length: 7 }, 484, 7552.94642857],
      ['dema', {}, 474, 7548.87923206],
      ['dema', { length: 7 }, 478, 7548.93780261],
      ['tema', {}, 466, 7547.5732006],
      ['tema', { length: 7 }, 472, 7550.23349476],
      ['trima', {}, 482, 7554.42],
      ['trima', { length: 7 }, 484, 7552.09375],
      ['kama', {}, 481, 7566.12986495],
      ['kama', { length: 7 }, 483, 7563.66806301],
      ['roc', {}, 476, -0.631578947368],
      ['roc', { length: 7 }, 483, -0.435069215557],
      ['sma', {}, 477, 7574.03571429],
      ['sma', { length: 7 }, 484, 7551.07142857],
      ['ema', {}, 477, 7568.22866695],
      ['ema', { length: 7 }, 484, 7558.18768922],
      ['rsi', {}, 476, 37.9419864245],
      ['rsi', { length: 7 }, 483, 35.2847500616],
      ['atr', {}, 476, 12.2912736878],
      ['atr', { length: 7 }, 483, 12.4759664998],
      ['mfi', {}, 476, 25.5740612929],
      ['mfi', { length: 7 }, 483, 16.382834824],
      ['cci', {}, 471, -90.3980903981],
      ['cci', { length: 7 }, 484, 22.2865412446],
      ['adx', {}, 463, 28.1331267614],
      ['adx', { length: 7 }, 477, 47.8225714726],
      ['obv', {}, 490, -1173824454],
      ['bb', {}, 471, { upper: 7630.25350455, middle: 7582.1, lower: 7533.94649545, width: 0.0127018911767 }],
      ['bb', { length: 7, stddev: 1.5 }, 484, { upper: 7560.99241745, middle: 7551.07142857, lower: 7541.15043969, width: 0.00262770362503 }],
      ['bb_talib', {}, 471, { upper: 7630.25350455, middle: 7582.1, lower: 7533.94649545, width: 0.0127018911767 }],
      ['bb_talib', { length: 7, stddev: 1.5 }, 484, { upper: 7560.99241745, middle: 7551.07142857, lower: 7541.15043969, width: 0.00262770362503 }],
      ['stoch', {}, 473, { stoch_k: 32.285115304, stoch_d: 31.8658280922 }],
      ['stoch', { length: 7, k: 4, d: 5 }, 477, { stoch_k: 40.7957094199, stoch_d: 27.7769792792 }],
      ['macd', {}, 457, { macd: -11.807231031, signal: -7.73770182126, histogram: -4.06952920978 }],
      ['macd', { fast_length: 5, slow_length: 13, signal_length: 4 }, 475, { macd: -11.6264485429, signal: -12.7733606771, histogram: 1.14691213419 }],
      ['macd_ext', {}, 457, { macd: -11.807231031, histogram: -4.06952920978, signal: -7.73770182126 }],
      ['macd_ext', { fast_period: 5, slow_period: 13, signal_period: 4, default_ma_type: 'SMA' }, 475, { macd: -18.8307692308, histogram: 5.8, signal: -24.6307692308 }],
      ['macd_ext', { fast_ma_type: 'WMA', slow_ma_type: 'KAMA', signal_ma_type: 'TEMA' }, 440, { macd: -18.3693192487, histogram: 1.3313859309, signal: -19.7007051796 }]
    ];

    for (const [name, options, count, last] of expected) {
      it(`${name} ${JSON.stringify(options)}`, async () => {
        const source = (sourceCandle as readonly string[]).includes(name) ? candlesAsc : closePrices;
        const { result } = await (indicators as any)[name](source, { key: 'result', indicator: name, options });
        assert.equal(result.length, count);

        const actual = result[count - 1];
        const pairs = typeof last === 'number' ? [[actual, last]] : Object.keys(last).map(key => [actual[key], last[key]]);
        for (const [value, reference] of pairs) {
          assert.ok(Math.abs(value - reference) <= 1e-9 * Math.max(1, Math.abs(reference)), `got ${value}, expected ${reference}`);
        }
      });
    }
  });

  describe('low-priced coins', () => {
    // 20 closes alternating between 0.00001 and 0.0000101: mean 0.00001005, standard deviation 0.00000005
    const closes = Array.from({ length: 20 }, (_, i) => (i % 2 ? 0.0000101 : 0.00001));

    for (const name of ['bb', 'bb_talib'] as const) {
      it(`${name} keeps the bands apart`, async () => {
        const result = await indicators[name](closes, { key: 'bb', indicator: name, options: { length: 20, stddev: 2 } });
        const [band] = result.bb;

        const assertClose = (actual: number, expected: number) => assert.ok(Math.abs(actual / expected - 1) < 1e-6, `got ${actual}, expected ${expected}`);
        assertClose(band.upper, 0.00001015);
        assertClose(band.middle, 0.00001005);
        assertClose(band.lower, 0.00000995);
        assertClose(band.width, 0.0000002 / 0.00001005);
      });
    }

    it('mfi ignores candles whose typical price did not move', async () => {
      // high + low + close is 0.00003 on every candle but the second
      const candle = (high: number, low: number, close: number, volume = 1000) => ({ time: 0, open: close, high, low, close, volume });
      const flat = [candle(0.00001001, 0.00000998, 0.00001001), candle(0.00001002, 0.00000999, 0.00000999)];
      const source = [flat[0], candle(0.00001002, 0.00001, 0.00001001, 3000), ...Array.from({ length: 13 }, (_, i) => flat[i % 2])];

      const result = await indicators.mfi(source, { key: 'mfi', indicator: 'mfi', options: { length: 14 } });
      // one candle up (0.00003003, three times the volume), one back down (0.00003)
      const expected = (100 * 3 * 3.003) / (3 * 3.003 + 3);
      assert.ok(Math.abs(result.mfi[0] - expected) < 1e-6, `got ${result.mfi[0]}, expected ${expected}`);
    });
  });

  it('mfi has a value when the traded amount is small', async () => {
    const source = candlesAsc.map(c => ({ ...c, volume: c.volume * 1e-15 }));
    const small = await indicators.mfi(source, { key: 'mfi', indicator: 'mfi' });
    const normal = await indicators.mfi(candlesAsc, { key: 'mfi', indicator: 'mfi' });
    assert.ok(Math.abs(small.mfi[small.mfi.length - 1] - normal.mfi[normal.mfi.length - 1]) < 1e-6);
  });

  it('accepts a period given as text, and drops its decimals', async () => {
    const asText = await indicators.sma(closePrices, { key: 'sma', indicator: 'sma', options: { length: '14.7' as any } });
    const asNumber = await indicators.sma(closePrices, { key: 'sma', indicator: 'sma', options: { length: 14 } });
    assert.deepEqual(asText, asNumber);
  });

  it('rsi is neutral when the price never moved', async () => {
    const result = await indicators.rsi(new Array(30).fill(10.1), { key: 'rsi', indicator: 'rsi', options: { length: 14 } });
    assert.deepEqual(new Set(result.rsi), new Set([50]));
  });

  // technicalindicators-based
  describe('stoch_rsi', () => {
    it('calculates stochastic RSI', async () => {
      const result = await indicators.stoch_rsi(closePrices, {
        key: 'stoch_rsi',
        indicator: 'stoch_rsi',
        options: { rsi_length: 14, stoch_length: 14, k: 3, d: 3 }
      });
      assert.equal(result.stoch_rsi.length > 0, true);

      const fifthResult = result.stoch_rsi[5] as any;
      assert.equal('stoch_k' in fifthResult, true);
      assert.equal('stoch_d' in fifthResult, true);
    });
  });

  describe('psar', () => {
    it('calculates parabolic SAR from candles', async () => {
      const result = await indicators.psar(candlesAsc, {
        key: 'psar',
        indicator: 'psar',
        options: { step: 0.02, max: 0.2 }
      });
      assert.equal(result.psar.length, candlesAsc.length);
      assert.equal(typeof result.psar[0], 'number');

      // Check values are positive numbers (prices)
      const lastValue = result.psar[result.psar.length - 1] as number;
      assert.equal(lastValue > 0, true, 'PSAR value should be positive');
      // 2018 BTC fixture: prices in $7,400-8,200 range
      assert.equal(lastValue > 7000 && lastValue < 9000, true, `PSAR should be in fixture price range, got ${lastValue}`);
    });

    it('psar values change over time', async () => {
      const result = await indicators.psar(candlesAsc, {
        key: 'psar',
        indicator: 'psar',
        options: { step: 0.02, max: 0.2 }
      });

      // PSAR should have different values (not constant)
      const values = result.psar as number[];
      const uniqueValues = new Set(values.slice(-50).map(v => Math.round(v * 100) / 100));
      assert.equal(uniqueValues.size > 1, true, 'PSAR should have varying values');
    });
  });

  describe('heikin_ashi', () => {
    it('calculates heikin ashi candles', async () => {
      const result = await indicators.heikin_ashi(candlesAsc, { key: 'heikin_ashi', indicator: 'heikin_ashi' });
      assert.equal(result.heikin_ashi.length, candlesAsc.length, 'Should return same number of candles');

      const firstCandle = result.heikin_ashi[0] as Candlestick;
      assert.equal('open' in firstCandle, true);
      assert.equal('high' in firstCandle, true);
      assert.equal('low' in firstCandle, true);
      assert.equal('close' in firstCandle, true);
    });
  });

  describe('wicked', () => {
    it('returns one entry per candle (no warmup)', async () => {
      const result = await indicators.wicked(candlesAsc, { key: 'wicked', indicator: 'wicked' });
      assert.equal(result.wicked.length, candlesAsc.length);
    });

    it('result is oldest-first matching input order', async () => {
      // Use a small slice to verify ordering: wicked[0] corresponds to candlesAsc[0]
      const slice = candlesAsc.slice(0, 5);
      const result = await indicators.wicked(slice, { key: 'wicked', indicator: 'wicked' });

      // Manually compute expected value for the first (oldest) candle
      const c = slice[0];
      const range = c.high - c.low;
      const calcPercent = (v: number, t: number) => Math.round((v / t) * 10000) / 100;
      const expectedTop = Math.abs(calcPercent(c.high - Math.max(c.close, c.open), range));

      assert.equal((result.wicked[0] as any).top, expectedTop, 'result[0] should correspond to oldest candle');
    });

    it('each entry has top, body, bottom fields', async () => {
      const result = await indicators.wicked(candlesAsc, { key: 'wicked', indicator: 'wicked' });
      const first = result.wicked[0] as any;
      assert.equal('top' in first, true, 'Should have top');
      assert.equal('body' in first, true, 'Should have body');
      assert.equal('bottom' in first, true, 'Should have bottom');
    });

    it('top + body + bottom roughly equals 100', async () => {
      const result = await indicators.wicked(candlesAsc, { key: 'wicked', indicator: 'wicked' });
      const last = result.wicked[result.wicked.length - 1] as any;
      const sum = last.top + last.body + last.bottom;
      // Due to rounding the sum is approximately 100
      assert.equal(sum >= 99 && sum <= 101, true, `top+body+bottom should ~= 100, got ${sum}`);
    });

    it('last entry corresponds to most recent candle', async () => {
      const slice = candlesAsc.slice(-3);
      const result = await indicators.wicked(slice, { key: 'wicked', indicator: 'wicked' });

      const c = slice[slice.length - 1]; // most recent
      const range = c.high - c.low;
      const calcPercent = (v: number, t: number) => Math.round((v / t) * 10000) / 100;
      const expectedBottom = Math.abs(calcPercent(c.low - Math.min(c.close, c.open), range));

      assert.equal(
        (result.wicked[result.wicked.length - 1] as any).bottom,
        expectedBottom,
        'last result should correspond to most recent candle'
      );
    });
  });

  describe('candles', () => {
    it('returns candles unchanged', async () => {
      const result = await indicators.candles(candlesAsc, { key: 'candles', indicator: 'candles' });
      assert.equal(result.candles.length, candlesAsc.length);
      assert.deepEqual(result.candles[0], candlesAsc[0]);
    });
  });
});
