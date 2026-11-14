"""Broker simulasi: harga emas sintetis (atau data CSV) + akun virtual.

Dipakai buat nyobain bot tanpa uang beneran, dan buat backtest.
"""
from __future__ import annotations

import csv
import math
import random
import time
from datetime import datetime, timedelta
from pathlib import Path

from .base import Broker, BrokerError

BAR = timedelta(minutes=15)


def synthetic_bars(start_price=2650.0, start_time=None, seed=None):
    """Generator candle M15 sintetis dengan rezim trend/sideways bergantian."""
    rng = random.Random(seed)
    t = start_time or datetime(2026, 1, 5, 0, 0)
    price, drift, regime_left = start_price, 0.0, 0
    vol = 0.0012  # ~volatilitas emas per candle M15
    while True:
        if regime_left <= 0:
            regime_left = rng.randint(40, 200)
            drift = rng.choice([0.0, 0.0, 1, -1]) * rng.uniform(0.00008, 0.00025)
        regime_left -= 1
        o = price
        hi = lo = o
        for _ in range(4):
            price *= math.exp(drift / 4 + rng.gauss(0, vol / 2))
            hi, lo = max(hi, price), min(lo, price)
        yield {"time": t, "open": o, "high": hi, "low": lo, "close": price}
        t += BAR
        if t.weekday() == 5:  # lompat weekend
            t += timedelta(days=2)


def csv_bars(path: str | Path):
    """Baca CSV export MT5 (<DATE> <TIME> <OPEN>...) atau time,open,high,low,close."""
    with open(path, newline="") as f:
        sample = f.read(2048)
        f.seek(0)
        dialect = csv.Sniffer().sniff(sample, delimiters=",;\t")
        reader = csv.reader(f, dialect)
        header = [h.strip("<>").lower() for h in next(reader)]
        idx = {h: i for i, h in enumerate(header)}
        for row in reader:
            if not row:
                continue
            if "date" in idx and "time" in idx:
                ts = f"{row[idx['date']]} {row[idx['time']]}"
            else:
                ts = row[idx.get("time", idx.get("datetime", 0))]
            t = _parse_time(ts)
            yield {
                "time": t,
                "open": float(row[idx["open"]]),
                "high": float(row[idx["high"]]),
                "low": float(row[idx["low"]]),
                "close": float(row[idx["close"]]),
            }


def _parse_time(ts: str) -> datetime:
    ts = ts.strip()
    for fmt in ("%Y.%m.%d %H:%M:%S", "%Y.%m.%d %H:%M", "%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%dT%H:%M:%S"):
        try:
            return datetime.strptime(ts, fmt)
        except ValueError:
            pass
    if ts.isdigit():
        return datetime.utcfromtimestamp(int(ts))
    raise ValueError(f"Format waktu ga dikenal: {ts}")


class PaperBroker(Broker):
    def __init__(self, balance=1000.0, bars=None, history=300, spread=0.30,
                 bar_seconds: float | None = 3.0, contract_size=100.0):
        self.bars = iter(bars if bars is not None else synthetic_bars())
        self.spread = spread
        self.bar_seconds = bar_seconds  # None = maju 1 candle tiap step (backtest)
        self.contract = contract_size
        self.balance = balance
        self.history: list[dict] = []
        self._pos: dict[int, dict] = {}
        self._closed: dict[int, dict] = {}
        self._next_ticket = int(time.time())  # unik antar restart
        self._last_step = time.monotonic()
        self.finished = False
        for _ in range(history):
            self._advance()

    # --- simulasi waktu ---
    def _advance(self) -> bool:
        try:
            bar = next(self.bars)
        except StopIteration:
            self.finished = True
            return False
        self.history.append(bar)
        if len(self.history) > 1000:
            self.history = self.history[-600:]
        self._check_stops(bar)
        return True

    def step(self) -> None:
        if self.bar_seconds is None:
            self._advance()
            return
        if time.monotonic() - self._last_step >= self.bar_seconds:
            self._last_step = time.monotonic()
            self._advance()

    def _check_stops(self, bar):
        for t, p in list(self._pos.items()):
            if p["side"] == "buy":
                if bar["low"] <= p["sl"]:
                    self._settle(t, p["sl"], bar["time"])
                elif bar["high"] >= p["tp"]:
                    self._settle(t, p["tp"], bar["time"])
            else:
                if bar["high"] + self.spread >= p["sl"]:
                    self._settle(t, p["sl"], bar["time"])
                elif bar["low"] + self.spread <= p["tp"]:
                    self._settle(t, p["tp"], bar["time"])

    def _pnl(self, p, price):
        d = 1 if p["side"] == "buy" else -1
        return (price - p["open_price"]) * d * p["lot"] * self.contract

    def _settle(self, ticket, price, when):
        p = self._pos.pop(ticket)
        pnl = round(self._pnl(p, price), 2)
        self.balance += pnl
        self._closed[ticket] = {"close_price": price, "close_time": when, "pnl": pnl}

    # --- antarmuka broker ---
    def now(self):
        return self.history[-1]["time"] + BAR

    def tick(self):
        bid = self.history[-1]["close"]
        return {"bid": bid, "ask": bid + self.spread}

    def account(self):
        eq = self.balance + sum(self._float(p) for p in self._pos.values())
        return {"balance": round(self.balance, 2), "equity": round(eq, 2), "currency": "USD"}

    def _float(self, p):
        t = self.tick()
        return self._pnl(p, t["bid"] if p["side"] == "buy" else t["ask"])

    def candles(self, n):
        return self.history[-n:]

    def spec(self):
        return {"contract_size": self.contract, "vol_min": 0.01, "vol_step": 0.01, "vol_max": 100.0, "digits": 2}

    def positions(self):
        return [dict(p, profit=round(self._float(p), 2)) for p in self._pos.values()]

    def open(self, side, lot, sl, tp, comment=""):
        if lot <= 0:
            raise BrokerError("lot tidak valid")
        t = self.tick()
        price = t["ask"] if side == "buy" else t["bid"]
        ticket = self._next_ticket
        self._next_ticket += 1
        self._pos[ticket] = {"ticket": ticket, "side": side, "lot": lot, "open_price": price,
                             "sl": sl, "tp": tp, "open_time": self.now(), "comment": comment}
        return ticket

    def modify_sl(self, ticket, sl):
        if ticket in self._pos:
            self._pos[ticket]["sl"] = sl

    def close(self, ticket):
        if ticket in self._pos:
            p = self._pos[ticket]
            t = self.tick()
            self._settle(ticket, t["bid"] if p["side"] == "buy" else t["ask"], self.now())

    def closed_result(self, ticket):
        return self._closed.get(ticket)
