export interface Candlestick {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface ZigzagResult {
  timePeriod: number;
  value: number;
  deviation: number;
  turningPoint: boolean;
}

export interface IndicatorOptions {
  [key: string]: any;
  length?: number;
  stddev?: number;
  fast_length?: number;
  slow_length?: number;
  signal_length?: number;
  rsi_length?: number;
  stoch_length?: number;
  k?: number;
  d?: number;
  step?: number;
  max?: number;
  source?: string;
  ranges?: number;
  deviation?: number;
  left?: number;
  right?: number;
}

export interface Indicator {
  key: string;
  indicator: string | Function;
  options?: IndicatorOptions;
}

export interface IndicatorResult {
  [key: string]: any;
}

// Source types for indicators
export type PriceSource = number[];
export type CandleSource = Candlestick[];
export type AnySource = PriceSource | CandleSource;

// Typed indicator function types
export type PriceIndicatorFn = (source: PriceSource, indicator: Indicator) => Promise<IndicatorResult>;
export type CandleIndicatorFn = (source: CandleSource, indicator: Indicator) => Promise<IndicatorResult>;
export type AnyIndicatorFn = (source: AnySource, indicator: Indicator) => Promise<IndicatorResult>;

// Lazy load modules
const getTalib = () => require('ta-lib') as typeof import('ta-lib');
const getTechnicalIndicators = () => require('technicalindicators') as typeof import('technicalindicators');

interface PivotPointsWithWicksResult {
  high?: { close?: number; high?: number };
  low?: { close?: number; low?: number };
}

function candles2MarketData(
  candles: CandleSource,
  length: number = 1000,
  keys: string[] = ['open', 'close', 'high', 'low', 'volume']
): Record<string, number[]> {
  return keys.reduce((acc, k) => ({ ...acc, [k]: candles.slice(-length).map(c => (c as any)[k]) }), {} as Record<string, number[]>);
}

function getPivotPointsWithWicks(candles: CandleSource, left: number, right: number): PivotPointsWithWicksResult {
  if (left + right + 1 > candles.length || left <= 1 || right < 0) {
    return {};
  }

  const range = candles.slice(-(left + right + 1));
  const result: PivotPointsWithWicksResult = {};

  for (const source of ['close', 'high', 'low']) {
    const middleValue = range[left][source as keyof Candlestick];
    const leftRange = range.slice(0, left);
    const rightRange = range.slice(-right);

    if (
      ['close', 'high'].includes(source) &&
      typeof leftRange.find(c => (c as any)[source] > middleValue) === 'undefined' &&
      typeof rightRange.find(c => (c as any)[source] >= middleValue) === 'undefined'
    ) {
      if (!result.high) result.high = {};
      result.high[source as 'close' | 'high'] = middleValue as number;
    }

    if (
      ['close', 'low'].includes(source) &&
      typeof leftRange.find(c => (c as any)[source] < middleValue) === 'undefined' &&
      typeof rightRange.find(c => (c as any)[source] <= middleValue) === 'undefined'
    ) {
      if (!result.low) result.low = {};
      result.low[source as 'close' | 'low'] = middleValue as number;
    }
  }

  return result;
}

/**
 * Strategy options are JSON from the user: a period can be text or have decimals
 */
const toPeriod = (value: unknown): number => Math.trunc(Number(value));

/**
 * Split candles into the arrays that TA-Lib takes
 */
function toPrices(candles: CandleSource) {
  return {
    high: candles.map(c => c.high),
    low: candles.map(c => c.low),
    close: candles.map(c => c.close),
    volume: candles.map(c => c.volume)
  };
}

/**
 * Bollinger Bands with the band width relative to the middle band
 */
function bollingerBands(source: PriceSource, indicator: Indicator): IndicatorResult {
  const { options = {} } = indicator;
  const stddev = Number(options.stddev || 2);
  const { outUpperBand, outMiddleBand, outLowerBand } = getTalib().bbands(source, {
    timePeriod: toPeriod(options.length || 20),
    nbDevUp: stddev,
    nbDevDn: stddev
  });

  return {
    [indicator.key]: Array.from(outMiddleBand, (middle, i) => ({
      upper: outUpperBand[i],
      middle,
      lower: outLowerBand[i],
      width: (outUpperBand[i] - outLowerBand[i]) / middle
    }))
  };
}

/**
 * ZigZag indicator
 */
function zigzag(ticks: Candlestick[], deviation: number = 5, arraySize: number = -1): ZigzagResult[] {
  const turningPoints: any[] = [];
  let basePrice = -1;
  let lastDeviation = 0;
  deviation /= 100;

  const startingTick = arraySize === -1 ? 0 : ticks.length - arraySize;

  for (let i = startingTick; i < ticks.length; ++i) {
    const close = parseFloat(ticks[i].close.toString());
    const high = parseFloat(ticks[i].high.toString());
    const low = parseFloat(ticks[i].low.toString());
    let positiveDeviation = high / basePrice - 1;
    let negativeDeviation = low / basePrice - 1;

    if (basePrice === -1) {
      basePrice = close;
      lastDeviation = 0;
      turningPoints.push({ timePeriod: i, value: close, deviation: lastDeviation });
      continue;
    }

    if (positiveDeviation >= deviation || (positiveDeviation > 0 && lastDeviation > 0)) {
      if (lastDeviation > 0) {
        positiveDeviation += lastDeviation;
        turningPoints.pop();
      }
      turningPoints.push({ timePeriod: i, value: high, deviation: positiveDeviation });
      lastDeviation = positiveDeviation;
      basePrice = high;
    } else if (negativeDeviation <= -deviation || (negativeDeviation < 0 && lastDeviation < 0)) {
      if (lastDeviation < 0) {
        negativeDeviation += lastDeviation;
        turningPoints.pop();
      }
      turningPoints.push({ timePeriod: i, value: low, deviation: negativeDeviation });
      lastDeviation = negativeDeviation;
      basePrice = low;
    } else if (i === ticks.length - 1) {
      if (positiveDeviation > 0) turningPoints.push({ timePeriod: i, value: high, deviation: positiveDeviation });
      else turningPoints.push({ timePeriod: i, value: low, deviation: negativeDeviation });
    }
  }

  const zigzagResult: ZigzagResult[] = [];

  for (let i = 0; i < turningPoints.length; ++i) {
    const turningPoint = turningPoints[i];
    zigzagResult.push({
      timePeriod: turningPoint.timePeriod,
      value: turningPoint.value,
      deviation: parseFloat((turningPoint.deviation * 100).toFixed(2)),
      turningPoint: turningPoint.deviation > deviation || turningPoint.deviation < -deviation
    });

    if (turningPoint.timePeriod >= ticks.length - 1) continue;

    const nextTurningPoint = turningPoints[i + 1];
    for (let j = turningPoint.timePeriod + 1; j < nextTurningPoint.timePeriod; ++j) {
      const distanceToTP = j - turningPoint.timePeriod;
      const distanceTPs = nextTurningPoint.timePeriod - turningPoint.timePeriod;
      const value = turningPoint.value + ((nextTurningPoint.value - turningPoint.value) / distanceTPs) * distanceToTP;
      const currentDeviation = value / turningPoint.value;

      zigzagResult.push({
        timePeriod: j,
        value: value,
        deviation: parseFloat((currentDeviation * 100).toFixed(2)),
        turningPoint: false
      });
    }
  }

  return zigzagResult;
}

/**
 * Simple SMA helper for custom indicators
 */
function calculateSMA(data: number[], period: number): number[] {
  const result: number[] = [];
  for (let i = period - 1; i < data.length; i++) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) {
      sum += data[j];
    }
    result.push(sum / period);
  }
  return result;
}

/**
 * Simple WMA helper for custom indicators (HMA)
 */
function calculateWMA(data: number[], period: number): number[] {
  const result: number[] = [];
  for (let i = period - 1; i < data.length; i++) {
    let sum = 0;
    let weightSum = 0;
    for (let j = 0; j < period; j++) {
      const weight = j + 1;
      sum += data[i - period + 1 + j] * weight;
      weightSum += weight;
    }
    result.push(sum / weightSum);
  }
  return result;
}

/**
 * Indicators that require full candle data (not just close prices)
 */
export const sourceCandle = [
  'cci',
  'pivot_points_high_low',
  'obv',
  'ao',
  'mfi',
  'stoch',
  'vwma',
  'atr',
  'adx',
  'volume_profile',
  'volume_by_price',
  'ichimoku_cloud',
  'zigzag',
  'wicked',
  'heikin_ashi',
  'psar',
  'hma',
  'candles'
] as const;

export const indicators = {
  // Bollinger Bands - requires price array
  bb: async (source: PriceSource, indicator: Indicator): Promise<IndicatorResult> => {
    return bollingerBands(source, indicator);
  },

  // On Balance Volume - requires candles
  obv: async (source: CandleSource, indicator: Indicator): Promise<IndicatorResult> => {
    const { close, volume } = toPrices(source);
    return { [indicator.key]: Array.from(getTalib().obv(close, { volume }).values) };
  },

  // Awesome Oscillator - requires candles
  ao: async (source: CandleSource, indicator: Indicator): Promise<IndicatorResult> => {
    const medianPrices = source.map(c => (c.high + c.low) / 2);
    const sma5 = calculateSMA(medianPrices, 5);
    const sma34 = calculateSMA(medianPrices, 34);

    const result: number[] = [];
    const offset = 33;
    for (let i = 0; i < sma5.length - (offset - 4); i++) {
      result.push(sma5[i + (offset - 4)] - sma34[i]);
    }

    return { [indicator.key]: result };
  },

  // Weighted Moving Average - requires price array
  wma: async (source: PriceSource, indicator: Indicator): Promise<IndicatorResult> => {
    return { [indicator.key]: Array.from(getTalib().wma(source, { timePeriod: toPeriod(indicator.options?.length ?? 9) }).values) };
  },

  // Double EMA - requires price array
  dema: async (source: PriceSource, indicator: Indicator): Promise<IndicatorResult> => {
    return { [indicator.key]: Array.from(getTalib().dema(source, { timePeriod: toPeriod(indicator.options?.length ?? 9) }).values) };
  },

  // Triple EMA - requires price array
  tema: async (source: PriceSource, indicator: Indicator): Promise<IndicatorResult> => {
    return { [indicator.key]: Array.from(getTalib().tema(source, { timePeriod: toPeriod(indicator.options?.length ?? 9) }).values) };
  },

  // Triangular MA - requires price array
  trima: async (source: PriceSource, indicator: Indicator): Promise<IndicatorResult> => {
    return { [indicator.key]: Array.from(getTalib().trima(source, { timePeriod: toPeriod(indicator.options?.length ?? 9) }).values) };
  },

  // Kaufman Adaptive MA - requires price array
  kama: async (source: PriceSource, indicator: Indicator): Promise<IndicatorResult> => {
    return { [indicator.key]: Array.from(getTalib().kama(source, { timePeriod: toPeriod(indicator.options?.length ?? 9) }).values) };
  },

  // Rate of Change - requires price array
  roc: async (source: PriceSource, indicator: Indicator): Promise<IndicatorResult> => {
    return { [indicator.key]: Array.from(getTalib().roc(source, { timePeriod: toPeriod(indicator.options?.length ?? 14) }).values) };
  },

  // Average True Range - requires candles
  atr: async (source: CandleSource, indicator: Indicator): Promise<IndicatorResult> => {
    return { [indicator.key]: Array.from(getTalib().atr(toPrices(source), { timePeriod: toPeriod(indicator.options?.length ?? 14) }).values) };
  },

  // Money Flow Index - requires candles
  mfi: async (source: CandleSource, indicator: Indicator): Promise<IndicatorResult> => {
    return { [indicator.key]: Array.from(getTalib().mfi(toPrices(source), { timePeriod: toPeriod(indicator.options?.length ?? 14) }).values) };
  },

  // Simple Moving Average - requires price array
  sma: async (source: PriceSource, indicator: Indicator): Promise<IndicatorResult> => {
    return { [indicator.key]: Array.from(getTalib().sma(source, { timePeriod: toPeriod(indicator.options?.length ?? 14) }).values) };
  },

  // Exponential Moving Average - requires price array
  ema: async (source: PriceSource, indicator: Indicator): Promise<IndicatorResult> => {
    return { [indicator.key]: Array.from(getTalib().ema(source, { timePeriod: toPeriod(indicator.options?.length ?? 14) }).values) };
  },

  // Relative Strength Index - requires price array
  rsi: async (source: PriceSource, indicator: Indicator): Promise<IndicatorResult> => {
    return { [indicator.key]: Array.from(getTalib().rsi(source, { timePeriod: toPeriod(indicator.options?.length ?? 14) }).values) };
  },

  // Hull Moving Average - can take candles or price array
  hma: async (source: AnySource, indicator: Indicator): Promise<IndicatorResult> => {
    const period = (indicator?.options?.length as number) || 9;
    const candleSource = (indicator.options?.source as string) || 'close';

    const data: number[] = typeof source[0] === 'object'
      ? (source as CandleSource).map(c => c[candleSource as keyof Candlestick] as number)
      : (source as PriceSource).slice();

    const halfPeriod = Math.floor(period / 2);
    const sqrtPeriod = Math.floor(Math.sqrt(period));

    const wmaHalf = calculateWMA(data, halfPeriod);
    const wmaFull = calculateWMA(data, period);

    const offset = period - halfPeriod;
    const rawData: number[] = [];
    for (let i = 0; i < wmaFull.length; i++) {
      rawData.push(2 * wmaHalf[i + offset] - wmaFull[i]);
    }

    return { [indicator.key]: calculateWMA(rawData, sqrtPeriod) };
  },

  // Commodity Channel Index - requires candles
  cci: async (source: CandleSource, indicator: Indicator): Promise<IndicatorResult> => {
    return { [indicator.key]: Array.from(getTalib().cci(toPrices(source), { timePeriod: toPeriod(indicator.options?.length ?? 20) }).values) };
  },

  // Volume Weighted MA - requires candles
  vwma: async (source: CandleSource, indicator: Indicator): Promise<IndicatorResult> => {
    const period = (indicator?.options?.length as number) || 20;

    const result: number[] = [];
    for (let i = period - 1; i < source.length; i++) {
      let sumPV = 0;
      let sumV = 0;
      for (let j = i - period + 1; j <= i; j++) {
        sumPV += source[j].close * source[j].volume;
        sumV += source[j].volume;
      }
      result.push(sumV > 0 ? sumPV / sumV : 0);
    }

    return { [indicator.key]: result };
  },

  // Stochastic Oscillator - requires candles
  stoch: async (source: CandleSource, indicator: Indicator): Promise<IndicatorResult> => {
    const { options = {} } = indicator;
    const { outSlowK, outSlowD } = getTalib().stoch(toPrices(source), {
      fastKPeriod: toPeriod(options.length || 14),
      slowKPeriod: toPeriod(options.k || 3),
      slowDPeriod: toPeriod(options.d || 3)
    });

    return { [indicator.key]: Array.from(outSlowK, (stoch_k, i) => ({ stoch_k, stoch_d: outSlowD[i] })) };
  },

  // MACD - requires price array
  macd: async (source: PriceSource, indicator: Indicator): Promise<IndicatorResult> => {
    const { options = {} } = indicator;
    const { outMacd, outMacdSignal, outMacdHist } = getTalib().macd(source, {
      fastPeriod: toPeriod(options.fast_length || 12),
      slowPeriod: toPeriod(options.slow_length || 26),
      signalPeriod: toPeriod(options.signal_length || 9)
    });

    return { [indicator.key]: Array.from(outMacd, (macd, i) => ({ macd, signal: outMacdSignal[i], histogram: outMacdHist[i] })) };
  },

  // Average Directional Index - requires candles
  adx: async (source: CandleSource, indicator: Indicator): Promise<IndicatorResult> => {
    return { [indicator.key]: Array.from(getTalib().adx(toPrices(source), { timePeriod: toPeriod(indicator.options?.length ?? 14) }).values) };
  },

  // Extended MACD with different MA types - requires price array
  macd_ext: async (source: PriceSource, indicator: Indicator): Promise<IndicatorResult> => {
    const { MAType } = getTalib();
    const maTypes = {
      SMA: MAType.SMA,
      EMA: MAType.EMA,
      WMA: MAType.WMA,
      DEMA: MAType.DEMA,
      TEMA: MAType.TEMA,
      TRIMA: MAType.TRIMA,
      KAMA: MAType.KAMA,
      MAMA: MAType.MAMA,
      T3: MAType.T3
    };
    const getMaTypeFromString = (maType: string) => maTypes[maType as keyof typeof maTypes] ?? MAType.EMA;

    const { options = {} } = indicator;
    const defaultMaType = (options.default_ma_type as string) || 'EMA';

    const { outMacd, outMacdSignal, outMacdHist } = getTalib().macdext(source, {
      fastPeriod: toPeriod(options.fast_period || 12),
      slowPeriod: toPeriod(options.slow_period || 26),
      signalPeriod: toPeriod(options.signal_period || 9),
      fastMaType: getMaTypeFromString(options.fast_ma_type || defaultMaType),
      slowMaType: getMaTypeFromString(options.slow_ma_type || defaultMaType),
      signalMaType: getMaTypeFromString(options.signal_ma_type || defaultMaType)
    });

    return { [indicator.key]: Array.from(outMacd, (macd, i) => ({ macd, histogram: outMacdHist[i], signal: outMacdSignal[i] })) };
  },

  // Bollinger Bands using talib - requires price array
  bb_talib: async (source: PriceSource, indicator: Indicator): Promise<IndicatorResult> => {
    return bollingerBands(source, indicator);
  },

  // Stochastic RSI - requires price array
  stoch_rsi: async (source: PriceSource, indicator: Indicator): Promise<IndicatorResult> => {
    const { options = {} } = indicator;
    const rsi_length = (options.rsi_length as number) || 14;
    const stoch_length = (options.stoch_length as number) || 14;
    const k = (options.k as number) || 3;
    const d = (options.d as number) || 3;

    const { StochasticRSI } = getTechnicalIndicators();
    const f = new StochasticRSI({
      values: source,
      rsiPeriod: rsi_length,
      stochasticPeriod: stoch_length,
      kPeriod: k,
      dPeriod: d
    });

    const results = f.getResult();
    return {
      [indicator.key]: results.map((r: { k: number; d: number }) => ({
        stoch_k: r.k,
        stoch_d: r.d
      }))
    };
  },

  // Parabolic SAR - requires candles
  psar: async (source: CandleSource, indicator: Indicator): Promise<IndicatorResult> => {
    const { options = {} } = indicator;
    const step = (options.step as number) || 0.02;
    const max = (options.max as number) || 0.2;

    const { PSAR } = getTechnicalIndicators();
    return {
      [indicator.key]: new PSAR({
        high: source.map(c => c.high),
        low: source.map(c => c.low),
        step,
        max
      }).getResult()
    };
  },

  // Heikin Ashi - requires candles
  heikin_ashi: async (source: CandleSource, indicator: Indicator): Promise<IndicatorResult> => {
    const { HeikinAshi } = getTechnicalIndicators();

    const results = new HeikinAshi({
      close: source.map(c => c.close),
      high: source.map(c => c.high),
      low: source.map(c => c.low),
      open: source.map(c => c.open),
      timestamp: source.map(c => c.time),
      volume: source.map(c => c.volume)
    }).getResult();

    const candles: Candlestick[] = [];
    const length = results.open?.length || 0;
    for (let i = 0; i < length; i++) {
      candles.push({
        close: results.close[i],
        high: results.high[i],
        low: results.low[i],
        open: results.open[i],
        time: results.timestamp[i],
        volume: results.volume[i]
      });
    }

    return { [indicator.key]: candles };
  },

  // Volume Profile - requires candles
  volume_profile: async (source: CandleSource, indicator: Indicator): Promise<IndicatorResult> => {
    const { options = {} } = indicator;
    const length = (options.length as number) || 200;
    const ranges = (options.ranges as number) || 14;

    const { VolumeProfile } = getTechnicalIndicators();

    return {
      [indicator.key]: new VolumeProfile({
        ...candles2MarketData(source, length),
        noOfBars: ranges
      } as any).getResult()
    };
  },

  // Volume by Price - requires candles
  volume_by_price: async (source: CandleSource, indicator: Indicator): Promise<IndicatorResult> => {
    const { options = {} } = indicator;
    const length = (options.length as number) || 200;
    const ranges = (options.ranges as number) || 12;

    const lookbackRange = source.slice(-length);

    const minMax = lookbackRange.reduce(
      (acc, c) => [Math.min(c.close, acc[0]), Math.max(c.close, acc[1])],
      [Number.MAX_VALUE, Number.MIN_VALUE]
    );

    const rangeSize = (minMax[1] - minMax[0]) / ranges;
    const rangeBlocks: Array<{ low: number; high: number; volume: number }> = [];

    let current = minMax[0];
    for (let i = 0; i < ranges; i++) {
      const volumes = lookbackRange
        .filter(c => c.close >= current && c.close < current + rangeSize)
        .map(c => c.volume);

      rangeBlocks.push({
        low: i === 0 ? current * 0.9999 : current,
        high: i === ranges - 1 ? minMax[1] * 1.0001 : current + rangeSize,
        volume: volumes.length > 0 ? volumes.reduce((x, y) => x + y, 0) : 0
      });

      current += rangeSize;
    }

    return { [indicator.key]: [rangeBlocks.reverse()] };
  },

  // ZigZag - requires candles
  zigzag: async (source: CandleSource, indicator: Indicator): Promise<IndicatorResult> => {
    const { options = {} } = indicator;
    const length = (options.length as number) || 1000;
    const deviation = (options.deviation as number) || 5;

    const result = zigzag(source.slice(-length), deviation);
    return { [indicator.key]: result.map(r => r.turningPoint ? r : {}) };
  },

  // Ichimoku Cloud - requires candles
  ichimoku_cloud: async (source: CandleSource, indicator: Indicator): Promise<IndicatorResult> => {
    const { options = {} } = indicator;
    const conversionPeriod = (options.conversionPeriod as number) || 9;
    const basePeriod = (options.basePeriod as number) || 26;
    const spanPeriod = (options.spanPeriod as number) || 52;
    const displacement = (options.displacement as number) || 26;

    const { IchimokuCloud } = getTechnicalIndicators();

    return {
      [indicator.key]: new IchimokuCloud({
        ...candles2MarketData(source, undefined, ['high', 'low']),
        conversionPeriod,
        basePeriod,
        spanPeriod,
        displacement
      } as any).getResult()
    };
  },

  // Pivot Points High/Low - requires candles
  pivot_points_high_low: async (source: CandleSource, indicator: Indicator): Promise<IndicatorResult> => {
    const { key, options = {} } = indicator;
    const left = (options.left as number) || 5;
    const right = (options.right as number) || 5;

    const result: any[] = [];

    for (let i = 0; i < source.length; i++) {
      const start = i - left - right;
      result.push(start < 0 ? {} : getPivotPointsWithWicks(source.slice(start, i + 1), left, right));
    }

    return { [key]: result };
  },

  // Wicked (candle wick analysis) - requires candles
  wicked: async (source: CandleSource, indicator: Indicator): Promise<IndicatorResult> => {
    const { key } = indicator;

    const results: Array<{ top: number; body: number; bottom: number }> = [];
    for (const c of source) {
      const range = c.high - c.low;
      const calcPercent = (value: number, total: number) => Math.round((value / total) * 10000) / 100;
      results.push({
        top: Math.abs(calcPercent(c.high - Math.max(c.close, c.open), range)),
        body: Math.abs(calcPercent(c.close - c.open, range)),
        bottom: Math.abs(calcPercent(c.low - Math.min(c.close, c.open), range))
      });
    }

    // oldest-first, matching all other indicators (no reverse)
    return { [key]: results };
  },

  // Candles (pass-through) - requires candles
  candles: async (source: CandleSource, indicator: Indicator): Promise<IndicatorResult> => ({
    [indicator.key]: source.slice()
  })
};

export default indicators;
