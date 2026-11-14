"""Otak bot: jalanin strategi, jaga risiko, catat jurnal, auto OFF."""
from __future__ import annotations

import json
import logging
import threading
import time
from datetime import datetime
from pathlib import Path

from .brokers.base import Broker, BrokerError
from .brokers.paper import PaperBroker
from .indicators import atr as atr_series
from .journal import Journal
from .risk import lot_size
from .strategy import MIN_BARS, evaluate

log = logging.getLogger("xaubot")

LOCK_TEXT = {
    "TARGET": "Target harian tercapai — bot OFF otomatis",
    "MAX_LOSS": "Batas loss harian kena — semua posisi ditutup, bot OFF",
    "LOSS_STREAK": "Kalah beruntun — bot istirahat sampai besok",
}


class Engine:
    def __init__(self, broker: Broker, store, journal: Journal, state_path: Path | None = None):
        self.b, self.store, self.j = broker, store, journal
        self.mode = store.settings.mode
        self.state_path = state_path
        self.lock = threading.RLock()
        self.running = False
        self.status = "OFF"
        self.day = None
        self.day_start_balance = None
        self.locked: str | None = None
        self.last_bar = None
        self.last_error = None
        self.snapshot: dict = {}
        self._stop_thread = threading.Event()
        self._load_state()

    # ---------- state harian (biar restart ga reset hitungan) ----------
    def _load_state(self):
        if self.state_path and self.state_path.exists() and not isinstance(self.b, PaperBroker):
            st = json.loads(self.state_path.read_text())
            self.day, self.day_start_balance, self.locked = st.get("day"), st.get("day_start_balance"), st.get("locked")

    def _save_state(self):
        if self.state_path:
            self.state_path.write_text(json.dumps(
                {"day": self.day, "day_start_balance": self.day_start_balance, "locked": self.locked}))

    def event(self, level, msg):
        log.info(msg)
        self.j.log(level, msg)

    # ---------- kontrol dari dashboard ----------
    def start(self) -> tuple[bool, str]:
        with self.lock:
            if self.running:
                return True, "Bot sudah ON"
            if self.locked:
                ok, why = self._limits_ok()
                if not ok:
                    return False, f"{LOCK_TEXT.get(self.locked, self.locked)}. {why}"
                self.locked = None
                self._save_state()
            self.running = True
            self.status = "ON — nunggu setup"
            self.event("info", "Bot dinyalakan")
            return True, "Bot ON"

    def stop(self, reason="Dimatikan manual", lock: str | None = None, close_all=False):
        with self.lock:
            if close_all:
                self.close_all(reason)
            self.running = False
            if lock:
                self.locked = lock
                self._save_state()
            self.status = LOCK_TEXT.get(lock, "OFF")
            self.event("warn" if lock else "info", f"Bot OFF: {reason}")

    def close_all(self, reason="Tutup semua"):
        with self.lock:
            for p in self.b.positions():
                try:
                    self.b.close(p["ticket"])
                    self.event("info", f"Tutup posisi #{p['ticket']} ({reason})")
                except BrokerError as e:
                    self.event("error", f"Gagal tutup #{p['ticket']}: {e}")
            self._sync_closed(note=reason)

    # ---------- perhitungan harian ----------
    def _today_stats(self, acct):
        start = self.day_start_balance or acct["balance"]
        pnl = acct["equity"] - start
        closed = self.j.closed_on(self.mode, self.day)
        streak = 0
        for t in reversed(closed):
            if t["pnl"] > 0:
                break
            streak += 1
        return start, pnl, len(self.j.trades_on(self.mode, self.day)), streak

    def _limits_ok(self):
        s = self.store.settings
        acct = self.b.account()
        start, pnl, n, streak = self._today_stats(acct)
        if pnl >= start * s.daily_target_pct / 100:
            return False, "Naikin target di Setting kalau mau lanjut hari ini."
        if pnl <= -start * s.daily_max_loss_pct / 100:
            return False, "Lanjut lagi besok ya."
        if streak >= s.max_consecutive_losses:
            return False, "Lanjut lagi besok ya."
        return True, ""

    def _sync_closed(self, note=""):
        """Posisi yang udah ga ada di broker -> catat hasilnya ke jurnal."""
        live = {p["ticket"] for p in self.b.positions()}
        for t in self.j.open_trades(self.mode):
            if t["ticket"] in live:
                continue
            res = self.b.closed_result(t["ticket"])
            if res is None:
                if isinstance(self.b, PaperBroker):
                    self.j.close_trade(t["ticket"], self.mode, t["open_time"], t["open_price"], 0.0, "simulasi di-restart")
                continue
            hit = note
            if not hit:
                if abs(res["close_price"] - t["tp"]) < 0.02:
                    hit = "TP"
                elif abs(res["close_price"] - t["sl"]) < 0.02:
                    hit = "SL" if res["pnl"] < 0 else "Trailing/BE"
            self.j.close_trade(t["ticket"], self.mode, res["close_time"], res["close_price"], res["pnl"], hit)
            self.event("win" if res["pnl"] > 0 else "loss",
                       f"Close #{t['ticket']} {t['side'].upper()} {t['lot']} lot: {res['pnl']:+.2f} ({hit or 'close'})")

    # ---------- loop utama ----------
    def tick(self):
        with self.lock:
            s = self.store.settings
            self.b.step()
            now = self.b.now()
            day = now.date().isoformat()
            acct = self.b.account()
            if day != self.day:
                was_locked = self.locked
                self.day, self.day_start_balance, self.locked = day, acct["balance"], None
                self._save_state()
                if was_locked and s.auto_resume_next_day and not self.running:
                    self.running = True
                    self.event("info", "Hari baru — bot ON lagi otomatis")
                elif was_locked:
                    self.status = "OFF"

            self._sync_closed()
            acct = self.b.account()
            positions = self.b.positions()
            start, pnl, n_today, streak = self._today_stats(acct)
            target = start * s.daily_target_pct / 100
            max_loss = start * s.daily_max_loss_pct / 100

            if self.running:
                if pnl >= target:
                    self.stop(f"target {pnl:+.2f} tercapai", lock="TARGET", close_all=True)
                elif pnl <= -max_loss:
                    self.stop(f"loss harian {pnl:+.2f}", lock="MAX_LOSS", close_all=True)
                elif streak >= s.max_consecutive_losses and not positions:
                    self.stop(f"{streak}x loss beruntun", lock="LOSS_STREAK")
                else:
                    self._trade(s, acct, positions, n_today, max_loss + pnl)

            acct = self.b.account()
            start, pnl, n_today, streak = self._today_stats(acct)
            self.snapshot = {
                "running": self.running, "status": self.status, "locked": self.locked, "mode": self.mode,
                "symbol": s.symbol, "server_time": now.isoformat(sep=" ", timespec="minutes"),
                "balance": round(acct["balance"], 2), "equity": round(acct["equity"], 2),
                "currency": acct.get("currency", "USD"),
                "day_start_balance": round(start, 2), "pnl_today": round(pnl, 2),
                "target_today": round(start * s.daily_target_pct / 100, 2),
                "max_loss_today": round(start * s.daily_max_loss_pct / 100, 2),
                "trades_today": n_today, "max_trades": s.max_trades_per_day, "loss_streak": streak,
                "positions": [{**p, "open_time": str(p["open_time"])} for p in self.b.positions()],
                "price": self.b.tick(), "last_error": self.last_error,
            }

    def _trade(self, s, acct, positions, n_today, loss_budget):
        candles = self.b.candles(300)
        if len(candles) < MIN_BARS:
            self.status = "ON — data candle belum cukup"
            return
        cur_atr = atr_series(candles, 14)[-1]
        if positions:
            self._manage(s, positions, cur_atr)
            self.status = "ON — pegang posisi"
            return
        if n_today >= s.max_trades_per_day:
            self.status = "ON — kuota trade hari ini habis"
            return
        hour = self.b.now().hour
        if not (s.trade_start_hour <= hour < s.trade_end_hour):
            self.status = f"ON — di luar jam trading ({s.trade_start_hour}:00–{s.trade_end_hour}:00)"
            return
        if candles[-1]["time"] == self.last_bar:
            return
        self.last_bar = candles[-1]["time"]
        tk = self.b.tick()
        spread = tk["ask"] - tk["bid"]
        if spread > s.max_spread:
            self.status = f"ON — spread lebar ({spread:.2f}), skip"
            return
        sig = evaluate(candles, s)
        if not sig:
            self.status = "ON — nunggu setup"
            return
        sl_dist = s.sl_atr * sig.atr
        spec = self.b.spec()
        lot = lot_size(acct["equity"], s.risk_per_trade_pct, sl_dist + spread, spec, budget=loss_budget * 0.9)
        if lot <= 0:
            self.status = "ON — sinyal di-skip: lot minimum kegedean buat batas risiko"
            if getattr(self, "_lot_warned", None) == self.day:
                return
            self._lot_warned = self.day
            self.event("warn", "Sinyal ada tapi lot minimum terlalu besar buat batas risiko — skip (modal kecil / risiko terlalu rendah)")
            return
        d = 1 if sig.side == "buy" else -1
        entry = tk["ask"] if d == 1 else tk["bid"]
        sl = entry - d * sl_dist
        tp = entry + d * s.tp_atr * sig.atr
        try:
            ticket = self.b.open(sig.side, lot, sl, tp, f"xaubot s{sig.score}")
        except BrokerError as e:
            self.event("error", f"Gagal buka posisi: {e}")
            return
        self.j.open_trade(ticket=ticket, mode=self.mode, symbol=s.symbol, side=sig.side, lot=lot,
                          open_time=self.b.now(), open_price=entry, sl=round(sl, 2), tp=round(tp, 2),
                          score=sig.score, reasons="; ".join(sig.reasons))
        self.event("info", f"OPEN {sig.side.upper()} {lot} lot @ {entry:.2f} SL {sl:.2f} TP {tp:.2f} "
                           f"(skor {sig.score}/5: {', '.join(sig.reasons)})")
        self.status = "ON — pegang posisi"

    def _manage(self, s, positions, a):
        """Breakeven & trailing stop: kunci profit, jangan biarin profit balik jadi loss."""
        tk = self.b.tick()
        for p in positions:
            d = 1 if p["side"] == "buy" else -1
            price = tk["bid"] if d == 1 else tk["ask"]
            gain = d * (price - p["open_price"])
            new_sl = None
            if gain >= s.breakeven_atr * a:
                be = p["open_price"] + d * 0.1 * a
                trail = price - d * s.trail_atr * a
                cand = max(be, trail) if d == 1 else min(be, trail)
                if d * (cand - p["sl"]) > 0.1 * a:
                    new_sl = cand
            if new_sl is not None:
                try:
                    self.b.modify_sl(p["ticket"], new_sl)
                    self.j.update_sl(p["ticket"], self.mode, round(new_sl, 2))
                except BrokerError as e:
                    self.event("error", f"Gagal geser SL #{p['ticket']}: {e}")

    # ---------- thread background ----------
    def run_forever(self):
        while not self._stop_thread.is_set():
            try:
                self.tick()
                self.last_error = None
            except Exception as e:  # jangan sampai thread mati
                log.exception("tick error")
                if str(e) != self.last_error:
                    self.j.log("error", f"Error: {e}")
                self.last_error = str(e)
                time.sleep(5)
            self._stop_thread.wait(self.store.settings.poll_seconds)

    def start_thread(self):
        th = threading.Thread(target=self.run_forever, daemon=True, name="xaubot-engine")
        th.start()
        return th

    def shutdown(self):
        self._stop_thread.set()
        self.b.shutdown()
