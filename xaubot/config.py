"""Pengaturan bot. Disimpan di data/settings.json, bisa diubah dari dashboard."""
from __future__ import annotations

import json
import os
import secrets
import threading
from dataclasses import asdict, dataclass, fields
from pathlib import Path

DATA_DIR = Path(os.environ.get("XAUBOT_DATA", Path(__file__).resolve().parent.parent / "data"))


@dataclass
class Settings:
    # --- koneksi ---
    mode: str = "paper"              # "paper" (simulasi) atau "mt5" (akun beneran/demo)
    symbol: str = "XAUUSD"           # sesuaikan nama simbol di broker lu (misal XAUUSDm, GOLD)
    timeframe: str = "M15"
    magic: int = 20261114            # ID unik biar bot cuma ngurus posisinya sendiri

    # --- manajemen risiko (yang bikin loss ga gede) ---
    risk_per_trade_pct: float = 0.5  # maksimal rugi per trade (% dari equity)
    daily_target_pct: float = 2.0    # target profit harian -> bot OFF sendiri
    daily_max_loss_pct: float = 1.5  # batas rugi harian -> tutup semua & OFF
    max_trades_per_day: int = 4
    max_consecutive_losses: int = 2  # kalah beruntun segini -> stop hari ini
    max_spread: float = 0.60         # dalam USD/harga; spread lebih lebar = skip
    auto_resume_next_day: bool = False

    # --- strategi ---
    min_score: int = 4               # 0-5, makin tinggi makin selektif
    sl_atr: float = 1.5
    tp_atr: float = 2.5
    breakeven_atr: float = 1.0       # profit segini ATR -> SL geser ke harga entry
    trail_atr: float = 1.2           # jarak trailing stop setelah breakeven
    atr_min: float = 1.0             # pasar terlalu sepi -> skip
    atr_max: float = 25.0            # pasar terlalu liar (news) -> skip
    trade_start_hour: int = 8        # jam server broker
    trade_end_hour: int = 21

    # --- lain-lain ---
    poll_seconds: float = 2.0
    paper_start_balance: float = 1000.0
    paper_bar_seconds: float = 3.0   # simulasi: 1 candle M15 tiap N detik nyata
    api_token: str = ""              # PIN dashboard

    # login MT5 (opsional, kalau terminal belum login)
    mt5_login: int = 0
    mt5_password: str = ""
    mt5_server: str = ""
    mt5_path: str = ""

    # field yang ga boleh diubah/dilihat dari dashboard
    PRIVATE = ("api_token", "mt5_password")

    def public(self) -> dict:
        d = asdict(self)
        for k in self.PRIVATE:
            d.pop(k, None)
        return d


class SettingsStore:
    def __init__(self, path: Path | None = None):
        self.path = path or DATA_DIR / "settings.json"
        self._lock = threading.Lock()
        self.settings = self._load()

    def _load(self) -> Settings:
        s = Settings()
        if self.path.exists():
            raw = json.loads(self.path.read_text())
            valid = {f.name for f in fields(Settings)}
            for k, v in raw.items():
                if k in valid:
                    setattr(s, k, v)
        if os.environ.get("XAUBOT_TOKEN"):
            s.api_token = os.environ["XAUBOT_TOKEN"]
        if not s.api_token:
            s.api_token = f"{secrets.randbelow(10**6):06d}"
        self._save(s)
        return s

    def _save(self, s: Settings) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps(asdict(s), indent=2))

    def update(self, changes: dict) -> Settings:
        """Update dari dashboard, dengan validasi tipe & batas wajar."""
        with self._lock:
            current = asdict(self.settings)
            types = {f.name: f.type for f in fields(Settings)}
            for k, v in changes.items():
                if k not in types or k in Settings.PRIVATE or k in ("mode", "magic"):
                    continue
                default = current[k]
                if isinstance(default, bool):
                    v = bool(v)
                elif isinstance(default, int):
                    v = int(v)
                elif isinstance(default, float):
                    v = float(v)
                else:
                    v = str(v)
                current[k] = v
            _validate(current)
            self.settings = Settings(**current)
            self._save(self.settings)
            return self.settings


def _validate(d: dict) -> None:
    def rng(key, lo, hi):
        if not lo <= d[key] <= hi:
            raise ValueError(f"{key} harus di antara {lo} dan {hi}")

    rng("risk_per_trade_pct", 0.05, 3.0)
    rng("daily_target_pct", 0.1, 50.0)
    rng("daily_max_loss_pct", 0.1, 20.0)
    rng("max_trades_per_day", 1, 50)
    rng("max_consecutive_losses", 1, 20)
    rng("min_score", 3, 5)
    rng("sl_atr", 0.3, 10)
    rng("tp_atr", 0.3, 20)
    rng("trade_start_hour", 0, 23)
    rng("trade_end_hour", 1, 24)
    if d["risk_per_trade_pct"] > d["daily_max_loss_pct"]:
        raise ValueError("Risiko per trade ga boleh lebih gede dari batas loss harian")
