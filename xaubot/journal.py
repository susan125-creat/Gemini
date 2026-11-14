"""Catatan trading (jurnal) di SQLite: data/journal.db"""
from __future__ import annotations

import sqlite3
import threading
from datetime import datetime

SCHEMA = """
CREATE TABLE IF NOT EXISTS trades (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket INTEGER, mode TEXT, symbol TEXT, side TEXT, lot REAL,
  open_time TEXT, open_price REAL, sl REAL, tp REAL, score INTEGER, reasons TEXT,
  close_time TEXT, close_price REAL, pnl REAL, status TEXT DEFAULT 'open', note TEXT
);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, time TEXT, level TEXT, message TEXT
);
"""


class Journal:
    def __init__(self, path):
        self.db = sqlite3.connect(str(path), check_same_thread=False)
        self.db.row_factory = sqlite3.Row
        self.lock = threading.Lock()
        with self.lock:
            self.db.executescript(SCHEMA)

    def _x(self, sql, args=()):
        with self.lock:
            cur = self.db.execute(sql, args)
            self.db.commit()
            return cur

    def open_trade(self, **t) -> None:
        self._x("INSERT INTO trades (ticket, mode, symbol, side, lot, open_time, open_price, sl, tp, score, reasons)"
                " VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                (t["ticket"], t["mode"], t["symbol"], t["side"], t["lot"], _iso(t["open_time"]),
                 t["open_price"], t["sl"], t["tp"], t["score"], t["reasons"]))

    def close_trade(self, ticket, mode, close_time, close_price, pnl, note=""):
        self._x("UPDATE trades SET close_time=?, close_price=?, pnl=?, status='closed', note=? "
                "WHERE ticket=? AND mode=? AND status='open'",
                (_iso(close_time), close_price, pnl, note, ticket, mode))

    def update_sl(self, ticket, mode, sl):
        self._x("UPDATE trades SET sl=? WHERE ticket=? AND mode=? AND status='open'", (sl, ticket, mode))

    def open_trades(self, mode):
        return [dict(r) for r in self._x("SELECT * FROM trades WHERE status='open' AND mode=?", (mode,))]

    def trades(self, mode, limit=100):
        return [dict(r) for r in self._x("SELECT * FROM trades WHERE mode=? ORDER BY id DESC LIMIT ?", (mode, limit))]

    def trades_on(self, mode, day: str):
        return [dict(r) for r in self._x("SELECT * FROM trades WHERE mode=? AND substr(open_time,1,10)=? ORDER BY id",
                                         (mode, day))]

    def closed_on(self, mode, day: str):
        return [dict(r) for r in self._x("SELECT * FROM trades WHERE mode=? AND status='closed' "
                                         "AND substr(close_time,1,10)=? ORDER BY close_time, id", (mode, day))]

    def stats(self, mode):
        rows = [dict(r) for r in self._x("SELECT pnl, close_time FROM trades WHERE mode=? AND status='closed' "
                                         "ORDER BY close_time, id", (mode,))]
        pnls = [r["pnl"] for r in rows]
        wins = [p for p in pnls if p > 0]
        losses = [p for p in pnls if p <= 0]
        eq = peak = dd = 0.0
        for p in pnls:
            eq += p
            peak = max(peak, eq)
            dd = max(dd, peak - eq)
        daily: dict[str, float] = {}
        for r in rows:
            k = r["close_time"][:10]
            daily[k] = round(daily.get(k, 0) + r["pnl"], 2)
        return {
            "total_trades": len(pnls),
            "wins": len(wins), "losses": len(losses),
            "winrate": round(100 * len(wins) / len(pnls), 1) if pnls else 0,
            "net_pnl": round(sum(pnls), 2),
            "avg_win": round(sum(wins) / len(wins), 2) if wins else 0,
            "avg_loss": round(sum(losses) / len(losses), 2) if losses else 0,
            "profit_factor": round(sum(wins) / -sum(losses), 2) if losses and sum(losses) < 0 else None,
            "max_drawdown": round(dd, 2),
            "daily": [{"day": k, "pnl": v} for k, v in sorted(daily.items())][-30:],
        }

    def log(self, level, message, when: datetime | None = None):
        self._x("INSERT INTO events (time, level, message) VALUES (?,?,?)",
                (_iso(when or datetime.now()), level, message))

    def events(self, limit=50):
        return [dict(r) for r in self._x("SELECT * FROM events ORDER BY id DESC LIMIT ?", (limit,))]


def _iso(t):
    return t.isoformat(sep=" ", timespec="seconds") if isinstance(t, datetime) else str(t)
