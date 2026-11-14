"""Uji strategi di data historis SEBELUM pakai uang beneran.

  python -m xaubot.backtest                      # data sintetis (cuma buat cek mesin jalan)
  python -m xaubot.backtest data/XAUUSD_M15.csv  # data asli export dari MT5

Export data di MT5: View > Symbols > XAUUSD > Bars > M15 > Request > Export.
"""
from __future__ import annotations

import argparse
import tempfile
from dataclasses import replace
from pathlib import Path

from .brokers.paper import PaperBroker, csv_bars, synthetic_bars
from .config import Settings
from .engine import Engine
from .journal import Journal


class _Store:
    def __init__(self, s):
        self.settings = s


def run(bars, settings: Settings | None = None, balance=1000.0, max_bars=None, spread=0.30):
    s = replace(settings or Settings(), mode="backtest", auto_resume_next_day=True)
    broker = PaperBroker(balance=balance, bars=bars, history=250, bar_seconds=None, spread=spread)
    j = Journal(":memory:")
    eng = Engine(broker, _Store(s), j)
    eng.running = True
    n = 0
    while not broker.finished and (max_bars is None or n < max_bars):
        eng.tick()
        if not eng.running and s.auto_resume_next_day and not eng.locked:
            eng.running = True
        n += 1
    eng.close_all("akhir backtest")
    return j.stats("backtest"), broker.account(), j


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("csv", nargs="?")
    ap.add_argument("--balance", type=float, default=1000.0)
    ap.add_argument("--bars", type=int, default=20000, help="jumlah candle (data sintetis)")
    ap.add_argument("--spread", type=float, default=0.30)
    ap.add_argument("--seed", type=int, default=7)
    a = ap.parse_args()
    if a.csv:
        bars, limit = csv_bars(a.csv), None
    else:
        print("!! Pakai data SINTETIS (acak). Hasil ini cuma ngecek mesin jalan, BUKAN bukti strategi profit.")
        bars, limit = synthetic_bars(seed=a.seed), a.bars
    stats, acct, _ = run(bars, balance=a.balance, max_bars=limit, spread=a.spread)
    print(f"\nModal awal : {a.balance:.2f}")
    print(f"Modal akhir: {acct['balance']:.2f}  ({(acct['balance'] / a.balance - 1) * 100:+.1f}%)")
    for k in ("total_trades", "wins", "losses", "winrate", "net_pnl", "avg_win", "avg_loss",
              "profit_factor", "max_drawdown"):
        print(f"{k:>14}: {stats[k]}")
    days = stats["daily"]
    if days:
        print(f"  (30 hari terakhir: {sum(1 for d in days if d['pnl'] > 0)} hari profit, "
              f"{sum(1 for d in days if d['pnl'] < 0)} hari loss)")


if __name__ == "__main__":
    main()
