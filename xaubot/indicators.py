"""Indikator teknikal sederhana tanpa dependensi luar."""
from __future__ import annotations


def ema(values: list[float], period: int) -> list[float]:
    if not values:
        return []
    k = 2.0 / (period + 1)
    out = [values[0]]
    for v in values[1:]:
        out.append(v * k + out[-1] * (1 - k))
    return out


def rsi(closes: list[float], period: int = 14) -> list[float]:
    """RSI Wilder. Nilai awal (sebelum cukup data) = 50."""
    out = [50.0] * len(closes)
    if len(closes) <= period:
        return out
    gains = losses = 0.0
    for i in range(1, period + 1):
        ch = closes[i] - closes[i - 1]
        gains += max(ch, 0)
        losses += max(-ch, 0)
    avg_g, avg_l = gains / period, losses / period
    for i in range(period, len(closes)):
        if i > period:
            ch = closes[i] - closes[i - 1]
            avg_g = (avg_g * (period - 1) + max(ch, 0)) / period
            avg_l = (avg_l * (period - 1) + max(-ch, 0)) / period
        out[i] = 100.0 if avg_l == 0 else 100 - 100 / (1 + avg_g / avg_l)
    return out


def atr(candles: list[dict], period: int = 14) -> list[float]:
    if not candles:
        return []
    trs = [candles[0]["high"] - candles[0]["low"]]
    for prev, c in zip(candles, candles[1:]):
        trs.append(max(c["high"] - c["low"], abs(c["high"] - prev["close"]), abs(c["low"] - prev["close"])))
    out = [trs[0]]
    for tr in trs[1:]:
        out.append((out[-1] * (period - 1) + tr) / period)
    return out
