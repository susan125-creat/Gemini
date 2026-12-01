# DUIT KITA

> Kelola uang bareng, lebih transparan, lebih teratur.

Web app keuangan bersama untuk pasangan. **Tanpa login, tanpa register, tanpa password.**
Satu orang membuat _Finance Room_, pasangannya bergabung dengan kode ruang, lalu semua
pendapatan & pengeluaran tersinkron **realtime** di HP maupun PC. Bisa dipasang sebagai
aplikasi (PWA) dan tetap bisa mencatat saat offline.

**Stack:** React 19 + TypeScript + Vite · Tailwind CSS 4 · Supabase (Postgres, Realtime,
Storage, Anonymous Auth, Row Level Security) · PWA (Workbox).

---

## Daftar isi

1. [Fitur](#fitur)
2. [Struktur project](#1-struktur-project)
3. [Database schema](#2-database-schema)
4. [Cara menjalankan di lokal](#3-cara-menjalankan-di-lokal)
5. [Cara deploy ke internet](#4-cara-deploy-ke-internet)
6. [Cara membuat Finance Room](#5-cara-membuat-finance-room)
7. [Cara menghubungkan HP pasangan](#6-cara-menghubungkan-hp-pasangan)
8. [Cara backup database](#7-cara-backup-database)
9. [Cara mengamankan Room](#8-cara-mengamankan-room)
10. [URL deployment](#9-url-deployment)
11. [Pengujian](#pengujian)

---

## Fitur

| Area | Yang tersedia |
|---|---|
| Akses | Buat Ruang / Gabung Ruang dengan kode `DK-XXXX-XXXX-XXXX`, tanpa akun. Perangkat diingat otomatis (sesi perangkat persisten). Link undangan `/?gabung=KODE` untuk WhatsApp. |
| Identitas | Device ID (Supabase anonymous user), Finance Room ID (UUID acak), orang/pengguna di dalam ruang (satu orang bisa punya beberapa perangkat). |
| Wallet | **Multi-wallet**: uang pribadi, uang pasangan, dan tabungan bersama terpisah; jumlah wallet tidak dibatasi (+ Tambah Wallet). Permission per wallet: **owner** (penuh), **shared** (wallet bersama; ubah/hapus hanya transaksi sendiri), **viewer** (VIEW ONLY). Semua dicek di database (RLS + trigger), bukan hanya disembunyikan di UI. Wallet switcher, ringkasan semua wallet, laporan/statistik/budget per wallet. |
| Transaksi | Pendapatan (masuk ke wallet), pengeluaran (ambil dari wallet), **transfer antar-wallet** dengan satu `transfer_id` (sumber −, tujuan +; tidak pernah dihitung sebagai pendapatan/pengeluaran). Kategori + subkategori bawaan & custom, Kebutuhan/Keinginan (wajib untuk pengeluaran, otomatis disarankan), alasan, tanggal & jam, metode pembayaran, catatan, foto struk. |
| Dashboard | Saldo saat ini, pendapatan/pengeluaran/sisa bulan ini, kebutuhan vs keinginan, quick action (+ Pendapatan, − Pengeluaran, Transfer, Budget), tagihan mendatang, budget, Bocor Halus, saldo per orang. |
| Hari ini | Pendapatan & pengeluaran per hari, total, saldo setelah setiap transaksi, navigasi tanggal. |
| Riwayat | Timeline per hari, pencarian (`Gojek`, `Jajan`, `Rp50.000`, `Alya`), filter jenis, orang, dan periode (hari/minggu/bulan/tahun/custom). |
| Detail & audit | Semua kolom transaksi, pencatat & perangkatnya, foto struk, **riwayat perubahan** (nilai lama → baru). Hapus = soft delete; tidak ada histori yang hilang. |
| Budget | Budget bulanan **per wallet** per kategori/subkategori/total, indikator visual, peringatan 80% dan 100%. |
| Tagihan rutin | Mingguan/bulanan/tahunan, aktif/nonaktif, pengingat H-1, tombol "Catat dibayar", atau dicatat otomatis (idempoten). |
| Laporan | Ringkasan bulanan, kategori & pengeluaran terbesar, jumlah transaksi, **insight dari data nyata**, perbandingan dengan bulan lalu, Bocor Halus. |
| Statistik | Cash flow, perkembangan saldo, kebutuhan vs keinginan, per kategori, pengeluaran harian — mingguan/bulanan/tahunan, masing-masing dengan tampilan tabel. |
| Activity Log | Transaksi dibuat/diubah/dihapus, budget, tagihan, kategori, perangkat bergabung/dicabut/diganti nama, kode diperbarui, restore. |
| Notifikasi | Notifikasi browser (jika diizinkan) + pusat notifikasi di aplikasi. |
| Data | Ekspor CSV, Excel, PDF per periode. Backup JSON **terenkripsi AES-256** dan restore yang idempoten. |
| Perangkat | Kelola perangkat, ganti nama, jadikan admin, cabut akses (otomatis memutar kode), keluar dari ruang. |
| PWA | Manifest, service worker, ikon, splash, offline fallback, antrean offline tanpa duplikasi, pintasan "Catat pengeluaran". |
| UI | Responsif (bottom navigation di HP, sidebar di desktop), tema terang/gelap, aksesibel (fokus keyboard, reduced motion, label ARIA). |

---

## 1. Struktur project

```
.
├── index.html                  # shell + splash screen ("Uang jelas, hubungan tenang.")
├── vite.config.ts              # Vite + React + Tailwind + PWA (manifest & service worker)
├── vercel.json / netlify.toml  # rewrite SPA + security headers untuk hosting
├── .env.example                # variabel lingkungan yang dibutuhkan
├── public/                     # favicon, ikon PWA, apple-touch-icon, robots.txt (noindex)
├── scripts/generate-icons.mjs  # membuat ikon PNG dari logo (Playwright)
├── supabase/
│   ├── config.toml             # konfigurasi Supabase CLI (anonymous sign-in aktif)
│   └── migrations/
│       └── 20261129000000_duit_kita.sql   # SELURUH skema, RLS, trigger audit, RPC, realtime, storage
├── tests/integration/
│   └── backend.test.mjs        # 16 tes keamanan & realtime terhadap Supabase sungguhan
└── src/
    ├── main.tsx, App.tsx       # entry, routing, error boundary
    ├── index.css               # design tokens (terang & gelap)
    ├── lib/
    │   ├── supabase.ts         # klien Supabase (sesi perangkat persisten)
    │   ├── analytics.ts        # saldo, ringkasan, budget, bocor halus, insight, deret waktu, pencarian
    │   ├── money.ts            # format & parse Rupiah (integer, tanpa floating point)
    │   ├── dates.ts            # format tanggal Indonesia & periode
    │   ├── outbox.ts, cache.ts # antrean offline & cache tampilan (IndexedDB)
    │   ├── crypto.ts           # backup AES-GCM-256 + PBKDF2
    │   ├── exporters.ts        # CSV, Excel (.xlsx), PDF
    │   ├── activityText.ts     # kalimat activity log & diff perubahan
    │   ├── device.ts, notify.ts, image.ts, errors.ts, constants.ts, types.ts, uuid.ts
    │   └── __tests__/          # unit test (vitest)
    ├── store/app.ts            # state global, boot sesi perangkat, realtime, sinkronisasi, aksi
    ├── hooks/                  # useMe, useLookups, useCategoryTree, useTheme, useMediaQuery
    ├── components/
    │   ├── ui/                 # Button, Sheet, Field, AmountInput, Segmented, Chip, Avatar, ...
    │   ├── layout/             # AppShell (sidebar, bottom nav, FAB, status sinkron, notifikasi)
    │   ├── tx/                 # TxForm, TxDetail, TxList, CategoryEditor
    │   └── charts/             # grafik SVG (bar, garis, batang horizontal, split bar)
    └── pages/                  # Onboarding, Dashboard, Today, Transactions, Budget, Reports,
                                # Stats, Activity, Settings, Profile, ConfigMissing
```

---

## 2. Database schema

Seluruh skema ada di [`supabase/migrations/20261129000000_duit_kita.sql`](supabase/migrations/20261129000000_duit_kita.sql).

| Tabel | Isi | Catatan penting |
|---|---|---|
| `rooms` | Finance Room: `id` (UUID acak), `name`, `timezone`, `leak_threshold` | Hanya admin yang bisa mengubah nama. |
| `room_secrets` | `access_code` `DK-XXXX-XXXX-XXXX` | Dipisah dari `rooms`; dibaca anggota, diubah lewat RPC admin. |
| `people` | Orang di dalam ruang (nama, avatar, warna) | Satu orang bisa punya banyak perangkat. |
| `devices` | Perangkat terdaftar: `device_id` = `auth.uid()`, `person_id`, nama perangkat, platform, `role` (`admin`/`member`), `last_seen_at`, `revoked_at` | Dasar semua izin. Dicabut = `revoked_at` terisi. |
| `categories` | Kategori & subkategori (2 level), `kind` income/expense, ikon, warna, klasifikasi bawaan, arsip | Kategori bawaan dibuat otomatis saat ruang dibuat. |
| `transactions` | `id` UUID dari perangkat, `type` (`income`/`expense`/`transfer`), `amount` **BIGINT Rupiah**, kategori, subkategori, `necessity` (`need`/`want`), alasan, catatan, metode, `occurred_at`, `person_id` (pencatat), `from/to_person_id` (transfer), `receipt_path`, `version`, `deleted_at` | Check constraint: nominal > 0, pengeluaran wajib kebutuhan/keinginan, transfer wajib 2 orang berbeda. Hapus = soft delete. |
| `budgets` | Budget bulanan per kategori/subkategori (atau total jika `category_id` null) | Unik per kategori. |
| `recurring` | Tagihan rutin: nominal, kategori, frekuensi, `next_due`, `auto_post`, `active` | Transaksi dari tagihan unik per (`recurring_id`, `recurring_due`) → tidak pernah dobel. |
| `activity_log` | Log audit: aktor (perangkat, orang, nama), aksi, entitas, `before`/`after`, `meta.changed` | **Hanya ditulis oleh trigger** — klien tidak bisa menulis, mengubah, atau menghapus log. |
| `private.join_attempts` | Percobaan join untuk rate limiting | Skema `private` tidak terekspos ke API. |

**RPC (dipanggil aplikasi):** `create_room`, `preview_room`, `join_room`, `touch_device`,
`rename_device`, `revoke_device`, `set_device_role`, `rotate_access_code`, `pay_recurring`,
`process_due_recurring`, `restore_backup`.

**Perhitungan:** saldo **tidak disimpan**. `Saldo = Σ pendapatan − Σ pengeluaran` dihitung dari
transaksi yang ada di database; transfer internal hanya memindahkan saldo antar orang
(lihat `src/lib/analytics.ts`, diuji di `src/lib/__tests__/analytics.test.ts`).

---

## 3. Cara menjalankan di lokal

Prasyarat: **Node.js 20+** dan **Docker** (untuk Supabase lokal) atau project Supabase cloud.

```bash
npm install
```

### Opsi A — Supabase lokal (disarankan untuk pengembangan)

```bash
npx supabase start            # menjalankan Postgres, Auth, Realtime, Storage di Docker
npx supabase db reset         # menerapkan supabase/migrations/*.sql
npx supabase status           # catat "API URL" dan "anon key"
```

Buat file `.env.local`:

```
VITE_SUPABASE_URL=http://127.0.0.1:54321
VITE_SUPABASE_ANON_KEY=<anon key dari `supabase status`>
```

### Opsi B — langsung ke project Supabase cloud

Ikuti langkah 4.1 di bawah, lalu isi `.env.local` dengan URL & anon key project tersebut.

### Jalankan

```bash
npm run dev        # http://localhost:5173 (juga bisa dibuka dari HP di jaringan yang sama)
npm test           # unit test
npm run build      # build produksi ke dist/
npm run preview    # coba build produksi (service worker aktif) di http://localhost:4173
```

---

## 4. Cara deploy ke internet

Arsitektur produksi: **frontend statis di Vercel/Netlify/Cloudflare Pages** + **Supabase cloud**
sebagai database, realtime, dan storage. Keduanya punya paket gratis dan HTTPS otomatis.

### 4.1 Siapkan Supabase (sekali saja)

1. Buat akun & project di <https://supabase.com> → **New project** (pilih region Singapore
   agar cepat dari Indonesia). Simpan password database.
2. Buka **SQL Editor** → **New query** → tempel seluruh isi
   `supabase/migrations/20261129000000_duit_kita.sql` → **Run**.
   _Alternatif CLI:_ `npx supabase link --project-ref <ref>` lalu `npx supabase db push`.
3. Buka **Authentication → Sign In / Providers**:
   - Aktifkan **Allow anonymous sign-ins** (wajib — ini identitas perangkat).
   - Biarkan **Allow new users to sign up** aktif (diperlukan untuk sesi anonim).
   - Matikan provider **Email** jika tidak dipakai (aplikasi tidak memakai email sama sekali).
4. (Disarankan) **Authentication → Attack Protection**: aktifkan CAPTCHA (Turnstile/hCaptcha)
   jika aplikasi dibuka publik, dan cek **Rate Limits** → "anonymous sign-ins".
5. Buka **Project Settings → API**: salin **Project URL** dan kunci **anon / publishable**.
   Kunci ini memang dirancang untuk frontend; data dilindungi Row Level Security.
   **Jangan pernah** memakai `service_role` / secret key di frontend.

Realtime dan bucket Storage `receipts` (privat) sudah dibuat oleh migrasi.

### 4.2 Deploy frontend ke Vercel (paling mudah)

1. Push repository ini ke GitHub.
2. Buka <https://vercel.com/new> → **Import** repository ini.
   Framework terdeteksi sebagai **Vite** (`vercel.json` sudah disertakan).
3. Di **Environment Variables** isi:
   - `VITE_SUPABASE_URL` = Project URL Supabase
   - `VITE_SUPABASE_ANON_KEY` = anon / publishable key
4. **Deploy**. Anda akan mendapat URL seperti `https://duit-kita.vercel.app`
   (nama bisa diganti di **Settings → Domains**, termasuk domain sendiri).
5. Kembali ke Supabase → **Authentication → URL Configuration** → isi **Site URL**
   dengan URL Vercel tersebut.

Atau gunakan tombol ini (ganti URL repository jika di-fork):

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fsusan125-creat%2FGemini&env=VITE_SUPABASE_URL,VITE_SUPABASE_ANON_KEY&project-name=duit-kita)

### 4.3 Alternatif: Netlify / Cloudflare Pages

- **Netlify:** _Add new site → Import from Git_. Build command `npm run build`,
  publish directory `dist` (sudah ada di `netlify.toml`). Isi dua environment variable yang sama.
- **Cloudflare Pages:** Framework preset _Vite_, build `npm run build`, output `dist`,
  isi dua environment variable yang sama.

Setiap perubahan environment variable butuh **redeploy** karena nilainya dibakar saat build.

---

## 5. Cara membuat Finance Room

1. Buka URL aplikasi di HP pertama (misalnya HP Ikhsan).
2. Ketuk **Buat Ruang**.
3. Isi **Nama ruang** (mis. `Keuangan Ikhsan & Alya`), **Nama kamu** (`Ikhsan`), dan nama
   perangkat (otomatis disarankan, mis. `HP Ikhsan`).
4. Ketuk **Buat ruang**. Sistem membuat Finance Room ID, kode akses acak
   (`DK-XXXX-XXXX-XXXX`), Device ID, dan identitas pengguna. Perangkat ini menjadi **admin**.
5. Ketuk **Salin kode** atau **Bagikan kode**, lalu **Masuk ke dashboard**.

Agar terasa seperti aplikasi: buka menu browser → **Tambahkan ke layar utama** (Android/Chrome)
atau **Bagikan → Add to Home Screen** (iPhone/Safari).

## 6. Cara menghubungkan HP pasangan

1. Kirim kode (atau pesan dari tombol **Bagikan kode**) ke pasangan lewat WhatsApp.
   Pesan tersebut berisi link `https://<url-anda>/?gabung=DK-...` yang mengisi kode otomatis.
2. Pasangan membuka link/URL aplikasi → **Gabung Ruang** → masukkan kode.
3. Nama ruang muncul. Pilih **Orang baru** dan isi nama (mis. `Alya`) → **Gabung**.
4. Selesai — langsung masuk dashboard, tanpa login. Transaksi dari kedua HP muncul di HP
   lainnya dalam hitungan detik tanpa refresh.

Menambah laptop/PC milik orang yang sama: buka aplikasi di laptop → **Gabung Ruang** →
masukkan kode → pilih nama yang **sudah ada** (mis. `Alya`). Transaksi dari laptop tetap
tercatat atas nama Alya dengan nama perangkat `Laptop Alya`.

## 7. Cara backup database

Ada tiga lapis:

1. **Backup dari aplikasi (disarankan rutin, mis. tiap bulan):** **Pengaturan → Data →
   Backup data**. Isi kata sandi backup → file `duitkita-backup-*.json` terunduh. Isinya seluruh
   transaksi (termasuk yang dihapus), kategori, budget, tagihan rutin, dan anggota, **terenkripsi
   AES-256-GCM** di perangkat (kata sandi tidak pernah dikirim ke server). Simpan di Google
   Drive/flashdisk. Pemulihan: **Pengaturan → Data → Restore dari backup** (khusus admin).
   Restore bersifat idempoten — data yang sudah ada dilewati, jadi tidak ada duplikat. Bisa juga
   dipulihkan ke ruang baru jika ruang lama hilang.
2. **Ekspor laporan:** CSV/Excel/PDF per periode dari **Laporan → Ekspor**.
3. **Backup level database (Supabase):**
   - Paket gratis: jalankan `npx supabase db dump --linked -f backup.sql --data-only`
     (atau `pg_dump` dengan connection string dari **Project Settings → Database**).
   - Paket Pro: backup harian otomatis + Point-in-Time Recovery di **Database → Backups**.

## 8. Cara mengamankan Room

Bagaimana aplikasi aman tanpa login:

- **Identitas perangkat:** setiap perangkat mendapat sesi anonim Supabase (JWT + refresh token
  yang disimpan di perangkat). `auth.uid()` = Device ID.
- **Row Level Security di semua tabel:** perangkat hanya bisa membaca/menulis data ruang tempat
  ia terdaftar dan belum dicabut. Perangkat luar mendapat hasil kosong. Realtime dan Storage juga
  tunduk pada aturan yang sama.
- **ID & kode acak:** Room ID = UUID v4 (122 bit acak). Kode akses 12 karakter dari 31 simbol
  (≈ 59 bit) dari generator acak kriptografis di database. Tidak ada ID seperti `room1`.
- **Rate limit:** maks. 8 percobaan kode salah per perangkat per 15 menit, maks. 5 ruang dibuat
  per perangkat per hari, maks. 12 perangkat aktif per ruang.
- **Anti-pemalsuan:** server selalu mengisi pencatat transaksi dari perangkat pemanggil; klien
  tidak bisa mencatat atas nama orang lain atau mengubah identitas/room transaksi.
- **Audit permanen:** log hanya ditulis trigger database; klien tidak punya izin menulis/menghapus.
  Transaksi tidak bisa dihapus permanen dari aplikasi (soft delete).
- **HTTPS** oleh Vercel/Netlify + header keamanan (`vercel.json`, `netlify.toml`), halaman
  tidak diindeks mesin pencari (`robots.txt`).
- **Hanya kunci publik di frontend.** Tidak ada secret/service key di kode aplikasi.

Yang perlu Anda lakukan:

1. Bagikan kode **hanya** ke pasangan, jangan di grup/status.
2. Setelah semua perangkat terhubung, buat **kode baru** (Pengaturan → Finance Room → Kode baru)
   agar kode lama yang mungkin tersimpan di chat tidak berlaku.
3. Jadikan perangkat pasangan **admin** juga (Pengaturan → Kelola perangkat → ikon perisai)
   supaya ruang tidak bergantung pada satu HP.
4. HP hilang/dijual: dari perangkat lain buka **Kelola perangkat → Cabut**. Akses langsung
   terputus (realtime) dan kode otomatis diganti.
5. Aktifkan kunci layar di HP — siapa pun yang memegang HP yang terbuka bisa membuka aplikasi,
   sama seperti aplikasi chat.
6. Lakukan backup terenkripsi secara berkala.

Catatan: jika data browser dihapus, sesi perangkat ikut hilang. Cukup gabung lagi dengan kode
terbaru dan pilih nama Anda; data tetap aman di cloud. Perangkat lama bisa dicabut dari daftar.

## 9. URL deployment

Deploy otomatis ke internet membutuhkan akun Supabase dan Vercel milik Anda sendiri
(kredensialnya tidak tersedia di lingkungan pengembangan ini), sehingga URL publik belum dibuat.
Dengan langkah [4.1](#41-siapkan-supabase-sekali-saja) dan [4.2](#42-deploy-frontend-ke-vercel-paling-mudah)
(±10 menit), Anda akan mendapat URL `https://<nama-project>.vercel.app` yang bisa dibuka dari
HP Anda, HP pasangan, laptop, dan PC.

---

## Pengujian

```bash
npm run typecheck          # TypeScript
npm test                   # unit test: uang, saldo, transfer, bocor halus, insight, budget, enkripsi
SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_ANON_KEY=<anon key> npm run test:integration
```

Tes integrasi (`tests/integration/backend.test.mjs`) menjalankan beberapa perangkat anonim
terhadap Supabase sungguhan dan memverifikasi: buat & gabung ruang, isolasi data antar ruang,
anti-pemalsuan pencatat, validasi nominal & kategori, audit log tidak bisa diubah, realtime antar
perangkat, insert idempoten (offline sync), tagihan rutin tanpa dobel, rotasi kode, backup/restore
idempoten, kebijakan Storage, pencabutan perangkat, dan rate limit.
