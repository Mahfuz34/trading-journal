# Trading Journal MVP (Spot + Perps)

This project is a simple browser-based trading journal that supports:

- Separate tracking for **Spot** and **Perpetual** trades.
- **Read-only Binance API credentials** storage (local browser storage in this MVP).
- **Daily performance** with daily PnL and equity curve over a selected period.
- **Evaluation section** with total trades, average profit, average hold time, and win rate.
- Partial-close trade logic (e.g. long 1 BTC, close 0.5, then close 0.5).
- A timeline chart showing entry/close points.
- Trade-level review notes: reasoning text, TradingView link, and screenshot URL.
- Date range filtering for end-of-week review.

## Run

```bash
python3 -m http.server 8000
```

Then open `http://localhost:8000`.

## Notes

- This MVP is client-side only and uses `localStorage`.
- Do not use API keys with withdraw/trade permissions.
- To integrate real Binance history, add backend endpoints and call Binance read-only account/trade APIs securely server-side.
