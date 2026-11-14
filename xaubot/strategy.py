"""Mesin sinyal: skor konfluensi trend-following + pullback.

Ini BUKAN ramalan. Bot cuma masuk kalau beberapa syarat searah sekaligus
(trend besar, pullback ke EMA, momentum, konfirmasi candle), dan pasar
lagi "normal" (volatilitas ga terlalu sepi / terlalu liar).
"""
from __future__ import annotations

from dataclasses import dataclass, field

from .indicators import atr, ema, rsi

MIN_BARS = 210


@dataclass
class Signal:
    side: str            # "buy" / "sell"
    score: int
    atr: float
    reasons: list[str] = field(default_factory=list)


def evaluate(candles: list[dict], s) -> Signal | None:
    """candles = candle yang SUDAH close, urut lama -> baru."""
    if len(candles) < MIN_BARS:
        return None
    closes = [c["close"] for c in candles]
    e50, e200 = ema(closes, 50), ema(closes, 200)
    r = rsi(closes, 14)
    a = atr(candles, 14)

    cur, cur_atr = candles[-1], a[-1]
    if not (s.atr_min <= cur_atr <= s.atr_max):
        return None
    # candle terakhir kegedean (spike/news) -> jangan kejar
    if cur["high"] - cur["low"] > 2.5 * cur_atr:
        return None

    best = None
    for side in ("buy", "sell"):
        d = 1 if side == "buy" else -1
        score, why = 0, []
        # 1) trend besar: EMA50 vs EMA200 dan harga di sisi yang benar
        if d * (e50[-1] - e200[-1]) > 0 and d * (cur["close"] - e200[-1]) > 0:
            score += 2
            why.append("trend searah (EMA50/200)")
        else:
            continue  # trend wajib, ga lawan arus
        # 2) EMA200 juga miring searah (trend sehat, bukan sideways)
        if d * (e200[-1] - e200[-20]) > 0:
            score += 1
            why.append("EMA200 miring searah")
        # 3) pullback: 5 candle terakhir sempat nyentuh area EMA50
        recent = candles[-5:]
        touched = any(
            (c["low"] <= e50[-5 + i] + 0.3 * cur_atr) if d == 1 else (c["high"] >= e50[-5 + i] - 0.3 * cur_atr)
            for i, c in enumerate(recent)
        )
        if touched and d * (cur["close"] - e50[-1]) > 0:
            score += 1
            why.append("pullback ke EMA50 lalu mantul")
        # 4) momentum RSI sehat (bukan jenuh)
        if (d == 1 and 50 <= r[-1] <= 68) or (d == -1 and 32 <= r[-1] <= 50):
            score += 1
            why.append(f"RSI {r[-1]:.0f} mendukung")
        # konfirmasi candle wajib searah
        if d * (cur["close"] - cur["open"]) <= 0:
            continue
        if score >= s.min_score and (best is None or score > best.score):
            best = Signal(side, score, cur_atr, why)
    return best
