"""Hitung lot dari risiko. Prinsip: kalau kena SL, rugi maksimal = risk% equity."""
from __future__ import annotations

import math


def lot_size(equity: float, risk_pct: float, sl_distance: float, spec: dict, budget: float | None = None) -> float:
    """Lot terbesar yang rugi-nya (kalau kena SL) <= risk% equity dan <= sisa budget harian.

    Kalau lot minimum broker aja udah kegedean buat risiko itu -> 0 (ga trade).
    """
    if sl_distance <= 0 or equity <= 0:
        return 0.0
    risk_money = equity * risk_pct / 100
    if budget is not None:
        risk_money = min(risk_money, budget)
    if risk_money <= 0:
        return 0.0
    raw = risk_money / (sl_distance * spec["contract_size"])
    step = spec["vol_step"]
    lot = math.floor(raw / step + 1e-9) * step
    if lot < spec["vol_min"] - 1e-12:
        return 0.0
    lot = min(lot, spec["vol_max"])
    decimals = max(0, -int(math.floor(math.log10(step)))) if step < 1 else 0
    return round(lot, decimals)
