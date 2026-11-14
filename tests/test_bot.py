import pytest
from fastapi.testclient import TestClient

from xaubot.backtest import run
from xaubot.brokers.paper import PaperBroker, synthetic_bars
from xaubot.config import SettingsStore
from xaubot.engine import Engine
from xaubot.journal import Journal
from xaubot.risk import lot_size
from xaubot.server import create_app

SPEC = {"contract_size": 100, "vol_min": 0.01, "vol_step": 0.01, "vol_max": 50}


def test_lot_size_respects_risk():
    # equity 1000, risk 1% = $10, SL $5 -> 10 / (5*100) = 0.02 lot
    assert lot_size(1000, 1.0, 5.0, SPEC) == 0.02
    # budget harian sisa $4 -> lot dikecilin
    assert lot_size(1000, 1.0, 2.0, SPEC, budget=4) == 0.02
    # modal kecil, lot min aja udah kegedean -> ga trade
    assert lot_size(100, 0.5, 10.0, SPEC) == 0.0


@pytest.fixture
def eng(tmp_path):
    store = SettingsStore(tmp_path / "settings.json")
    broker = PaperBroker(balance=1000, bars=synthetic_bars(seed=1), bar_seconds=1e9)  # harga diam
    e = Engine(broker, store, Journal(tmp_path / "j.db"))
    e.tick()
    return e


def test_target_hit_turns_bot_off_and_blocks_restart(eng):
    assert eng.start()[0]
    eng.b.balance += 25  # +2.5% > target 2%
    eng.tick()
    assert not eng.running and eng.locked == "TARGET"
    ok, msg = eng.start()
    assert not ok and "Target" in msg
    eng.store.update({"daily_target_pct": 5})  # naikin target -> boleh lanjut
    assert eng.start()[0]


def test_max_loss_closes_positions(eng):
    eng.start()
    t = eng.b.open("buy", 0.01, 1.0, 99999.0)
    eng.j.open_trade(ticket=t, mode=eng.mode, symbol="XAUUSD", side="buy", lot=0.01, open_time=eng.b.now(),
                     open_price=1, sl=1, tp=99999, score=5, reasons="test")
    eng.b.balance -= 20  # -2% > batas 1.5%
    eng.tick()
    assert not eng.running and eng.locked == "MAX_LOSS"
    assert eng.b.positions() == []
    assert eng.j.open_trades(eng.mode) == []


def test_backtest_never_breaks_daily_loss_limit_much():
    stats, acct, j = run(synthetic_bars(seed=3), max_bars=6000)
    assert stats["total_trades"] > 0
    worst_day = min(d["pnl"] for d in stats["daily"])
    assert worst_day > -1000 * 0.015 * 1.5  # batas 1.5% + toleransi slippage gap


def test_api_requires_pin(eng):
    eng.store.settings.api_token = "123456"
    with TestClient(create_app(eng, start_thread=False)) as c:
        assert c.get("/api/status").status_code == 401
        h = {"X-Token": "123456"}
        assert c.get("/api/status", headers=h).json()["mode"] == "paper"
        assert c.post("/api/start", headers=h).json()["ok"]
        r = c.put("/api/settings", headers=h, json={"risk_per_trade_pct": 99})
        assert r.status_code == 400
        assert "api_token" not in c.get("/api/settings", headers=h).json()
        assert c.get("/").status_code == 200
