from __future__ import annotations

from abc import ABC, abstractmethod
from datetime import datetime


class BrokerError(Exception):
    pass


class Broker(ABC):
    """Antarmuka yang sama untuk simulasi dan MT5.

    Posisi: dict {ticket, side, lot, open_price, sl, tp, profit, open_time}
    Candle: dict {time(datetime), open, high, low, close}
    """

    def step(self) -> None:
        """Dipanggil tiap loop. Simulasi pakai ini buat jalanin harga."""

    @abstractmethod
    def now(self) -> datetime: ...

    @abstractmethod
    def account(self) -> dict: ...  # {balance, equity, currency}

    @abstractmethod
    def candles(self, n: int) -> list[dict]: ...  # candle yang sudah close

    @abstractmethod
    def tick(self) -> dict: ...  # {bid, ask}

    @abstractmethod
    def spec(self) -> dict: ...  # {contract_size, vol_min, vol_step, vol_max, digits}

    @abstractmethod
    def positions(self) -> list[dict]: ...

    @abstractmethod
    def open(self, side: str, lot: float, sl: float, tp: float, comment: str) -> int: ...

    @abstractmethod
    def modify_sl(self, ticket: int, sl: float) -> None: ...

    @abstractmethod
    def close(self, ticket: int) -> None: ...

    @abstractmethod
    def closed_result(self, ticket: int) -> dict | None: ...  # {close_price, close_time, pnl}

    def shutdown(self) -> None:
        pass
