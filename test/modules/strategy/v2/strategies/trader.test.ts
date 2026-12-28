import assert from 'assert';
import fs from 'fs';
import * as path from 'path';
import { Trader } from '../../../../../src/strategy/strategies/trader';
import { StrategyExecutor } from '../../../../../src/modules/strategy/v2/typed_backtest';
import { Candlestick } from '../../../../../src/dict/candlestick';

interface RawCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

function createCandleFixtures(): RawCandle[] {
  return JSON.parse(fs.readFileSync(path.join(__dirname, '../fixtures/btc-usdt-15m.json'), 'utf8'));
}

function toCandlestickInstances(candles: RawCandle[]): Candlestick[] {
  return candles.map(c => new Candlestick(c.time, c.open, c.high, c.low, c.close, c.volume));
}

function toAscOrder(candles: Candlestick[]): Candlestick[] {
  return candles.slice().reverse();
}

describe('#Trader', () => {
  let candlesAsc: Candlestick[];
  let executor: StrategyExecutor;

  beforeEach(() => {
    const rawCandles = createCandleFixtures();
    candlesAsc = toAscOrder(toCandlestickInstances(rawCandles));
    executor = new StrategyExecutor({} as any, {} as any, {} as any, {} as any, {} as any, {} as any);
  });

  describe('strategy initialization', () => {
    it('creates strategy with default options', () => {
      const s = new Trader();
      assert.equal(s.getDescription(), 'Bollinger Bands squeeze breakout — long only (experimental)');

      const opts = s.getOptions();
      assert.equal(opts.bb_length, 40);
      assert.equal(opts.bb_width_threshold, 0.05);
    });

    it('creates strategy with custom options', () => {
      const s = new Trader({ bb_length: 20, bb_width_threshold: 0.03 });
      assert.equal(s.getOptions().bb_length, 20);
      assert.equal(s.getOptions().bb_width_threshold, 0.03);
    });

    it('defines bb indicator', () => {
      const s = new Trader();
      const indicators = s.defineIndicators();
      assert.equal(indicators.bb.name, 'bb');
    });
  });

  describe('signal generation', () => {
    it('generates only valid signals on fixture data', async () => {
      const s = new Trader();
      const results = await executor.execute(s, candlesAsc);

      const signals = results.filter(r => r.signal !== undefined);
      console.log(`    Trader: ${signals.length} signals from ${results.length} candles`);

      for (const sig of signals) {
        assert.equal(
          ['long', 'short', 'close'].includes(sig.signal!),
          true,
          `Invalid signal: ${sig.signal}`
        );
      }
    });

    it('only generates long signals (long-only strategy)', async () => {
      const s = new Trader();
      const results = await executor.execute(s, candlesAsc);

      const shortSignals = results.filter(r => r.signal === 'short');
      assert.equal(shortSignals.length, 0, 'Trader should not generate short signals');
    });

    const countLongs = async (closes: number[]) => {
      const candles = closes.map((close, i) => new Candlestick(1700000000 + i * 60, close, close, close, close, 1000));
      return (await executor.execute(new Trader(), candles)).filter(r => r.signal === 'long').length;
    };

    it('stays out while the price does not move', async () => {
      for (const price of [20.228, 7359.24, 4.8492, 1, 0.00001]) {
        assert.equal(await countLongs(new Array(100).fill(price)), 0, `price ${price}`);
      }
    });

    it('gives the same signals at any price level', async () => {
      const wave = Array.from({ length: 200 }, (_, i) => 1 + 0.004 * Math.sin(i / 3) + 0.004 * Math.sin(i / 17));
      const longs = await countLongs(wave);
      assert.ok(longs > 0);
      assert.equal(await countLongs(wave.map(close => close * 0.00001)), longs);
    });
  });
});
