# Mood Dip

Buys a Bollinger Band dip only when the crowd mood around the coin is not too bearish. Long only.

## Entry / Exit

- Long: the close crosses back above the lower band and the mood is at least `min_mood`
- Close: the close reaches the middle band. The mood never blocks an exit.

## Mood

The mood is the [AssetFeed Sentiment Index](https://assetfeed.com/market-data/api?utm_source=github&utm_medium=pr&utm_campaign=integrations&utm_content=crypto-trading-bot) of the coin: one value per day, from 0 (very bearish) to 100 (very bullish).
It is a filter on the dip, not a trading signal of its own.

Set your key before you start the bot:

```
ASSETFEED_API_KEY=your-key npm start
```

The strategy averages the days 2 to 4 before the candle, because the data can be two days behind.
Days with too few posts have no value and are left out.

No new position is opened when there is no mood: no key, a failed request, or no values for those days.
The signal debug output shows the reason, and a failed request is also written to the console once per coin.

The strategy asks for the last 7 days, at most once a day per coin while the bot runs.
If your key includes more history, set `ASSETFEED_DAYS` to 14, 30, 90, 180 or 365.
In a backtest only candles inside that window have a mood, so older candles never open a position.

## Configuration

```json
{
  "period": "15m",
  "asset": "bitcoin",
  "min_mood": 40,
  "bb_length": 20
}
```

- `asset`: set it to the AssetFeed slug (not the ticker) of the coin you trade, e.g. `ethereum` for ETH/USDT
- `min_mood`: raise it to buy fewer dips
