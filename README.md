# XAU Bot — bot trading emas (XAUUSD) + dashboard di HP

Bot otomatis buat MetaTrader 5, plus aplikasi di HP buat **ON/OFF**, liat **jurnal trading**, dan atur **target & batas loss**.

> ⚠️ **Baca dulu.** Ga ada bot yang bisa jamin profit atau "ga pernah loss". Bot ini dibuat
> buat **disiplin**: rugi per trade dibatasi, otomatis berhenti kalau target/batas loss harian kena,
> dan semua trade tercatat. Wajib tes di mode **simulasi** dan **akun demo** minimal 2–4 minggu
> sebelum pakai uang beneran. Pakai uang yang siap hilang.

## Fitur

| Fitur | Cara kerja |
|---|---|
| Tombol ON/OFF | Di HP. OFF = ga buka posisi baru (posisi lama tetap pakai SL/TP). |
| Target harian | P/L hari ini ≥ target → tutup semua posisi, bot **OFF sendiri**. |
| Batas loss harian | P/L hari ini ≤ -batas → tutup semua, bot OFF. |
| Loss beruntun | Kalah X kali berturut-turut → istirahat sampai besok. |
| Risiko per trade | Lot dihitung otomatis: kalau kena SL, rugi ≤ X% equity. Lot ga pernah melebihi sisa jatah loss harian. |
| Breakeven + trailing | Profit udah jalan → SL digeser ke entry, lalu ngikutin harga. |
| Filter pasar | Ga entry pas spread lebar, volatilitas ekstrem (news), atau di luar jam trading. |
| Jurnal | Semua trade (entry, SL/TP, hasil, alasan entry), winrate, drawdown, grafik P/L harian. |
| PIN | Dashboard dikunci PIN. |

### Strategi ("AI"-nya)
Mesin skor konfluensi di timeframe M15. Bot cuma entry kalau **searah trend besar** (EMA50 vs EMA200)
plus minimal 2 dari: EMA200 miring searah, pullback ke EMA50 lalu mantul, RSI mendukung —
dan candle terakhir harus konfirmasi. SL = 1.5×ATR, TP = 2.5×ATR. Semua angka bisa diatur di Setting.
Ini bukan ramalan; ini aturan yang konsisten dan bisa diuji.

## Cara pakai

### 1. Coba mode simulasi dulu (tanpa MT5, bisa di PC apa aja)
```bash
pip install -r requirements.txt
python -m xaubot.server
```
Buka `http://localhost:8000`, masukin PIN yang muncul di terminal. Mode simulasi pakai harga emas
**sintetis** dan saldo virtual $1000 (1 candle M15 = 3 detik, biar cepet keliatan).

### 2. Backtest pakai data asli
Di MT5: **View → Symbols → XAUUSD → Bars → M15 → Request → Export** → simpan CSV, lalu:
```bash
python -m xaubot.backtest data/XAUUSD_M15.csv --balance 1000
```
Kalau hasilnya jelek di data asli, **jangan dipakai live** — atur ulang Setting dan tes lagi.

### 3. Sambung ke MT5 (akun DEMO dulu!)
Butuh **Windows** (PC atau VPS Windows yang nyala 24 jam) dengan MT5 terbuka & login.
1. Di MT5: tombol **Algo Trading** di toolbar harus ON.
2. Edit `data/settings.json` (muncul setelah jalan pertama kali):
   ```json
   "mode": "mt5",
   "symbol": "XAUUSD"
   ```
   Ganti `symbol` sesuai nama di Market Watch broker lu (misal `XAUUSDm`, `XAUUSD.`, `GOLD`).
3. Double-click `jalankan_bot.bat`.

### 4. Pasang di HP kayak aplikasi
- HP dan PC satu WiFi: buka `http://IP-PC:8000` di Chrome HP (cek IP pakai `ipconfig`).
- Dari mana aja (rekomendasi): install **Tailscale** di PC/VPS dan HP, lalu buka `http://nama-pc:8000`.
  Jangan buka port 8000 langsung ke internet.
- Di Chrome HP: menu ⋮ → **Add to Home screen / Install app**. Muncul ikon XAU Bot kayak APK biasa.

> Bot-nya jalan di PC/VPS, bukan di HP. HP cuma remote. Kalau PC mati, bot berhenti
> (posisi yang kebuka tetap aman karena SL/TP ada di server broker).

## Catatan modal
Dengan risiko 0.5% per trade dan SL ~4–8 USD, lot minimum 0.01 butuh equity sekitar **$800–1600**.
Modal lebih kecil → bot bakal skip sinyal (sengaja, biar ga over-risk). Solusinya: akun **cent**,
atau naikin risiko per trade (ga disarankan lewat 1%).

## Struktur
```
xaubot/strategy.py   sinyal entry          xaubot/engine.py    loop utama + aturan risiko
xaubot/risk.py       hitung lot            xaubot/journal.py   jurnal SQLite
xaubot/brokers/      mt5.py & paper.py     xaubot/server.py    API + dashboard
xaubot/backtest.py   uji data historis     web/                aplikasi HP (PWA)
```
Tes: `pip install pytest httpx && python -m pytest`
