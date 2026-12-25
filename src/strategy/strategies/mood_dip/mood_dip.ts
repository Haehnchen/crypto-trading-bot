/**
 * Mood Dip Strategy - buys a Bollinger Band dip only when the crowd mood is not too bearish
 *
 * Long: close crosses back above the lower band and the mood of the coin is at least "min_mood"
 * Close: close reaches the middle band (the mood never blocks an exit)
 *
 * The mood is the AssetFeed Sentiment Index: https://assetfeed.com/market-data/api?utm_source=github&utm_medium=pr&utm_campaign=integrations&utm_content=crypto-trading-bot
 * It needs an API key in the ASSETFEED_API_KEY environment variable.
 */

import strategy, { StrategyBase, TypedStrategyContext, StrategySignal, type TypedIndicatorDefinition, type BollingerBandsResult } from '@strategy';

// ============== Strategy Options ==============

export interface MoodDipOptions {
  period?: '1m' | '3m' | '5m' | '15m' | '30m' | '1h' | '4h' | '1d';
  /** AssetFeed coin slug of the traded pair, e.g. "bitcoin" or "ethereum" */
  asset?: string;
  /** Sentiment index from 0 (very bearish) to 100 (very bullish) */
  min_mood?: number;
  bb_length?: number;
}

// ============== Indicator Definition ==============

export type MoodDipIndicators = {
  bb: TypedIndicatorDefinition<'bb'>;
  candles: TypedIndicatorDefinition<'candles'>;
};

// ============== Mood ==============

const DEFAULT_DAYS = '7';
const ALLOWED_DAYS = ['3', '7', '14', '30', '90', '180', '365'];

const DAY = 86400;
const HOUR = 3600 * 1000;

interface Mood {
  /** UTC date => index value, null for a day with too few posts to tell */
  days: Map<string, number | null>;
  error?: string;
}

// one request per coin and day: the strategy runs on every candle and the index is a daily value
const cache = new Map<string, { expires: number; mood: Promise<Mood> }>();
const history = new Map<string, Mood['days']>();

/** Why the key was refused and what to do, or undefined for other failures */
function refusal(status: number, code: string): string | undefined {
  if (status === 401 || code === 'too_many_invalid_keys') {
    return 'AssetFeed: this key was not accepted, check ASSETFEED_API_KEY';
  }

  if (status === 403 && code === 'tier_restricted') {
    return 'AssetFeed: this key does not include that many days, set ASSETFEED_DAYS to 7 or fewer';
  }

  if (status === 403) {
    return 'AssetFeed: this request was refused for this key';
  }

  return status === 429 ? 'AssetFeed: this key has no requests left for now' : undefined;
}

async function fetchDays(asset: string, days: Mood['days']): Promise<void> {
  const key = process.env.ASSETFEED_API_KEY;
  if (!key) {
    throw new Error('ASSETFEED_API_KEY is not set');
  }

  const span = process.env.ASSETFEED_DAYS?.trim() || DEFAULT_DAYS;
  if (!ALLOWED_DAYS.includes(span)) {
    throw new Error(`ASSETFEED_DAYS must be one of ${ALLOWED_DAYS.join(', ')}`);
  }

  const query = new URLSearchParams({ class: 'crypto', identifier: asset, kind: 'index', days: span });
  const response = await fetch(`https://api.assetfeed.com/api/v2/get_chart_data?${query}`, {
    headers: { Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(10000)
  });

  const body: any = await response.json().catch(() => undefined);
  if (!response.ok || !Array.isArray(body?.data?.series)) {
    const code = body?.error?.code ?? '';
    throw new Error(refusal(response.status, code) ?? `AssetFeed request failed: ${response.status} ${code}`.trim());
  }

  for (const point of body.data.series) {
    days.set(point.date, point.value);
  }
}

const warned = new Set<string>();

// the debug output alone is easy to miss, so the reason also goes to the console, once per coin
function warnOnce(asset: string, message: string): void {
  if (!warned.has(`${asset} ${message}`)) {
    warned.add(`${asset} ${message}`);
    console.warn(`mood_dip (${asset}): ${message}`);
  }
}

function loadMood(asset: string): Promise<Mood> {
  const cached = cache.get(asset);
  if (cached && Date.now() < cached.expires) {
    return cached.mood;
  }

  // days of earlier requests are kept, so older candles keep their mood while the bot runs
  const days = history.get(asset) ?? new Map();
  history.set(asset, days);

  const entry = { expires: Date.now() + 24 * HOUR, mood: undefined as Promise<Mood> };
  entry.mood = fetchDays(asset, days).then(
    () => ({ days }),
    (error: Error) => {
      entry.expires = Date.now() + HOUR;
      warnOnce(asset, error.message);
      return { days, error: error.message };
    }
  );
  cache.set(asset, entry);

  return entry.mood;
}

/**
 * Average index of the days 2 to 4 before the candle. The data can be two days behind,
 * so live runs and backtests read the same days. Days without a value are left out.
 */
function moodBefore(days: Mood['days'], time: number): number | null {
  const values = [2, 3, 4].map(ago => days.get(new Date((time - ago * DAY) * 1000).toISOString().slice(0, 10))).filter(value => typeof value === 'number');

  return values.length > 0 ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

// ============== Strategy Implementation ==============

export class MoodDip extends StrategyBase<MoodDipIndicators, MoodDipOptions> {
  getDescription(): string {
    return 'Bollinger Band dip buy, only when the AssetFeed mood of the coin is not too bearish';
  }

  defineIndicators(): MoodDipIndicators {
    return {
      bb: strategy.indicator.bb({
        length: this.options.bb_length
      }),
      candles: strategy.indicator.candles()
    };
  }

  async execute(context: TypedStrategyContext<MoodDipIndicators>, signal: StrategySignal): Promise<void> {
    const [previousBand, band] = context.getIndicatorSlice('bb', 2) as BollingerBandsResult[];
    if (!previousBand || !band) {
      return;
    }

    const [previousClose, close] = context.getLastPrices(2);

    signal.debugAll({ bb_lower: band.lower, bb_middle: band.middle });

    if (context.isLong()) {
      if (close >= band.middle) {
        signal.close();
      }

      return;
    }

    // dip is over: the close is back above the lower band
    if (!(previousClose < previousBand.lower && close >= band.lower)) {
      return;
    }

    const { days, error } = await loadMood(this.options.asset);
    const candle = context.getLatestIndicator('candles') as { time: number };
    const mood = moodBefore(days, candle.time);

    signal.debugAll({ asset: this.options.asset, mood: mood ?? 'unknown' });
    if (error) {
      signal.debugAll({ mood_error: error });
    }

    if (mood === null) {
      signal.debugAll({ message: 'dip_skipped_no_mood' });
    } else if (mood < this.options.min_mood) {
      signal.debugAll({ message: 'dip_skipped_mood' });
    } else {
      signal.debugAll({ message: 'dip_bought' });
      signal.goLong();
    }
  }

  protected getDefaultOptions(): MoodDipOptions {
    return {
      period: '15m',
      asset: 'bitcoin',
      min_mood: 40,
      bb_length: 20
    };
  }
}
