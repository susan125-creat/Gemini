"""Koneksi ke MetaTrader 5 (butuh Windows + terminal MT5 terbuka & login).

pip install MetaTrader5
Di MT5: Tools > Options > Expert Advisors > centang "Allow algorithmic trading".
"""
from __future__ import annotations

from datetime import datetime, timezone

from .base import Broker, BrokerError

try:
    import MetaTrader5 as mt5
except ImportError:  # biar modul lain tetap bisa di-import di Linux/Mac
    mt5 = None

TF = {"M1": "TIMEFRAME_M1", "M5": "TIMEFRAME_M5", "M15": "TIMEFRAME_M15",
      "M30": "TIMEFRAME_M30", "H1": "TIMEFRAME_H1", "H4": "TIMEFRAME_H4"}


def _ts(sec) -> datetime:
    # waktu MT5 = jam server broker, disimpan sebagai epoch "palsu"
    return datetime.fromtimestamp(int(sec), tz=timezone.utc).replace(tzinfo=None)


class MT5Broker(Broker):
    def __init__(self, s):
        if mt5 is None:
            raise BrokerError("Paket MetaTrader5 belum ter-install (pip install MetaTrader5) — cuma jalan di Windows.")
        kw = {}
        if s.mt5_path:
            kw["path"] = s.mt5_path
        if s.mt5_login:
            kw.update(login=int(s.mt5_login), password=s.mt5_password, server=s.mt5_server)
        if not mt5.initialize(**kw):
            raise BrokerError(f"Gagal konek MT5: {mt5.last_error()}")
        self.symbol, self.magic = s.symbol, s.magic
        self.tf = getattr(mt5, TF[s.timeframe])
        if not mt5.symbol_select(self.symbol, True):
            raise BrokerError(f"Simbol {self.symbol} ga ada di broker. Cek nama di Market Watch (misal XAUUSDm / GOLD).")
        info = mt5.terminal_info()
        if info is not None and not info.trade_allowed:
            raise BrokerError("Algo Trading di MT5 masih mati. Nyalain tombol 'Algo Trading' di toolbar MT5.")

    def _info(self):
        i = mt5.symbol_info(self.symbol)
        if i is None:
            raise BrokerError(f"symbol_info gagal: {mt5.last_error()}")
        return i

    def now(self):
        t = mt5.symbol_info_tick(self.symbol)
        return _ts(t.time) if t else datetime.utcnow()

    def account(self):
        a = mt5.account_info()
        if a is None:
            raise BrokerError(f"account_info gagal: {mt5.last_error()}")
        return {"balance": a.balance, "equity": a.equity, "currency": a.currency}

    def candles(self, n):
        rates = mt5.copy_rates_from_pos(self.symbol, self.tf, 1, n)  # pos 1 = skip candle yang belum close
        if rates is None:
            raise BrokerError(f"Gagal ambil candle: {mt5.last_error()}")
        return [{"time": _ts(r["time"]), "open": float(r["open"]), "high": float(r["high"]),
                 "low": float(r["low"]), "close": float(r["close"])} for r in rates]

    def tick(self):
        t = mt5.symbol_info_tick(self.symbol)
        if t is None:
            raise BrokerError("Ga ada harga (market tutup?)")
        return {"bid": t.bid, "ask": t.ask}

    def spec(self):
        i = self._info()
        return {"contract_size": i.trade_contract_size, "vol_min": i.volume_min, "vol_step": i.volume_step,
                "vol_max": i.volume_max, "digits": i.digits,
                "stops_level": i.trade_stops_level * i.point}

    def positions(self):
        out = []
        for p in mt5.positions_get(symbol=self.symbol) or []:
            if p.magic != self.magic:
                continue
            out.append({"ticket": p.ticket, "side": "buy" if p.type == mt5.POSITION_TYPE_BUY else "sell",
                        "lot": p.volume, "open_price": p.price_open, "sl": p.sl, "tp": p.tp,
                        "profit": p.profit + p.swap, "open_time": _ts(p.time)})
        return out

    def _filling(self):
        fm = self._info().filling_mode
        if fm & 1:
            return mt5.ORDER_FILLING_FOK
        if fm & 2:
            return mt5.ORDER_FILLING_IOC
        return mt5.ORDER_FILLING_RETURN

    def _send(self, req):
        res = mt5.order_send(req)
        if res is None:
            raise BrokerError(f"order_send gagal: {mt5.last_error()}")
        if res.retcode not in (mt5.TRADE_RETCODE_DONE, mt5.TRADE_RETCODE_PLACED):
            raise BrokerError(f"Order ditolak ({res.retcode}): {res.comment}")
        return res

    def open(self, side, lot, sl, tp, comment=""):
        t = self.tick()
        d = self._info().digits
        req = {"action": mt5.TRADE_ACTION_DEAL, "symbol": self.symbol, "volume": float(lot),
               "type": mt5.ORDER_TYPE_BUY if side == "buy" else mt5.ORDER_TYPE_SELL,
               "price": t["ask"] if side == "buy" else t["bid"],
               "sl": round(sl, d), "tp": round(tp, d), "deviation": 30, "magic": self.magic,
               "comment": comment[:31], "type_time": mt5.ORDER_TIME_GTC, "type_filling": self._filling()}
        res = self._send(req)
        for p in mt5.positions_get(symbol=self.symbol) or []:
            if p.ticket == res.order or p.identifier == res.order:
                return p.ticket
        return res.order

    def modify_sl(self, ticket, sl):
        ps = mt5.positions_get(ticket=ticket)
        if not ps:
            return
        d = self._info().digits
        self._send({"action": mt5.TRADE_ACTION_SLTP, "symbol": self.symbol, "position": ticket,
                    "sl": round(sl, d), "tp": ps[0].tp, "magic": self.magic})

    def close(self, ticket):
        ps = mt5.positions_get(ticket=ticket)
        if not ps:
            return
        p = ps[0]
        t = self.tick()
        is_buy = p.type == mt5.POSITION_TYPE_BUY
        self._send({"action": mt5.TRADE_ACTION_DEAL, "symbol": self.symbol, "position": ticket,
                    "volume": p.volume, "type": mt5.ORDER_TYPE_SELL if is_buy else mt5.ORDER_TYPE_BUY,
                    "price": t["bid"] if is_buy else t["ask"], "deviation": 30, "magic": self.magic,
                    "comment": "xaubot close", "type_time": mt5.ORDER_TIME_GTC, "type_filling": self._filling()})

    def closed_result(self, ticket):
        deals = mt5.history_deals_get(position=ticket)
        if not deals:
            return None
        exits = [d for d in deals if d.entry in (mt5.DEAL_ENTRY_OUT, mt5.DEAL_ENTRY_OUT_BY)]
        if not exits:
            return None
        pnl = sum(d.profit + d.swap + d.commission + getattr(d, "fee", 0.0) for d in deals)
        last = exits[-1]
        return {"close_price": last.price, "close_time": _ts(last.time), "pnl": round(pnl, 2)}

    def shutdown(self):
        mt5.shutdown()
