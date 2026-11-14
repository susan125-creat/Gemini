"""API + dashboard. Jalankan: python -m xaubot.server"""
from __future__ import annotations

import hmac
import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .brokers.paper import PaperBroker
from .config import DATA_DIR, SettingsStore
from .engine import Engine
from .journal import Journal

WEB = Path(__file__).resolve().parent.parent / "web"


def build_engine(store: SettingsStore) -> Engine:
    s = store.settings
    if s.mode == "mt5":
        from .brokers.mt5 import MT5Broker
        broker = MT5Broker(s)
    else:
        broker = PaperBroker(balance=s.paper_start_balance, bar_seconds=s.paper_bar_seconds)
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    return Engine(broker, store, Journal(DATA_DIR / "journal.db"), DATA_DIR / f"state_{s.mode}.json")


def create_app(engine: Engine | None = None, start_thread=True) -> FastAPI:
    store = engine.store if engine else SettingsStore()
    eng = engine or build_engine(store)

    @asynccontextmanager
    async def lifespan(app):
        if start_thread:
            eng.start_thread()
        else:
            eng.tick()
        yield
        eng.shutdown()

    app = FastAPI(title="XAU Bot", lifespan=lifespan)

    def auth(x_token: str = Header(default="")):
        if not hmac.compare_digest(x_token, store.settings.api_token):
            raise HTTPException(401, "PIN salah")

    api = [Depends(auth)]

    @app.get("/api/status", dependencies=api)
    def status():
        return eng.snapshot

    @app.post("/api/start", dependencies=api)
    def start():
        ok, msg = eng.start()
        if not ok:
            raise HTTPException(409, msg)
        return {"ok": True, "message": msg}

    @app.post("/api/stop", dependencies=api)
    def stop():
        eng.stop()
        return {"ok": True}

    @app.post("/api/close_all", dependencies=api)
    def close_all():
        eng.stop("Tutup semua dari dashboard", close_all=True)
        return {"ok": True}

    @app.get("/api/settings", dependencies=api)
    def get_settings():
        return store.settings.public()

    @app.put("/api/settings", dependencies=api)
    def put_settings(changes: dict):
        try:
            return store.update(changes).public()
        except (ValueError, TypeError) as e:
            raise HTTPException(400, str(e))

    @app.get("/api/trades", dependencies=api)
    def trades(limit: int = 100):
        return eng.j.trades(eng.mode, min(limit, 1000))

    @app.get("/api/stats", dependencies=api)
    def stats():
        return eng.j.stats(eng.mode)

    @app.get("/api/events", dependencies=api)
    def events(limit: int = 50):
        return eng.j.events(min(limit, 500))

    @app.get("/")
    def index():
        return FileResponse(WEB / "index.html")

    app.mount("/", StaticFiles(directory=WEB), name="web")
    return app


def main():
    import uvicorn

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
    store = SettingsStore()
    host = os.environ.get("XAUBOT_HOST", "0.0.0.0")
    port = int(os.environ.get("XAUBOT_PORT", "8000"))
    print("=" * 50)
    print(f" XAU Bot  | mode: {store.settings.mode.upper()}  | simbol: {store.settings.symbol}")
    print(f" Dashboard: http://localhost:{port}")
    print(f" PIN dashboard: {store.settings.api_token}")
    print("=" * 50)
    uvicorn.run(create_app(build_engine(store)), host=host, port=port, log_level="warning")


if __name__ == "__main__":
    main()
