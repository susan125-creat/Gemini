import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import {
  Archive, Bell, Copy, Download, FileDown, KeyRound, LogOut, Moon, Pencil, Plus, RotateCcw, Share2, ShieldCheck, Smartphone, Upload,
} from 'lucide-react';
import {
  collectBackup, leaveRoom, restoreBackup, revokeDevice, rotateCode, saveCategory, setDeviceRole, toast, updateRoom, useApp,
} from '@/store/app';
import { useCategoryTree, useMe } from '@/hooks/useRoom';
import { useTheme } from '@/hooks/useTheme';
import { PLATFORM_LABEL } from '@/lib/device';
import { relativeTime, fmt } from '@/lib/dates';
import { errorMessage } from '@/lib/errors';
import { formatRp, isValidAmount } from '@/lib/money';
import { encryptBackup, decryptBackup, type EncryptedBackup } from '@/lib/crypto';
import { downloadBlob } from '@/lib/exporters';
import { notificationPermission, requestNotificationPermission } from '@/lib/notify';
import type { Category, Device } from '@/lib/types';
import { Card, PageHeader } from '@/components/ui/Section';
import { Button, IconButton } from '@/components/ui/Button';
import { Segmented } from '@/components/ui/Segmented';
import { Sheet } from '@/components/ui/Sheet';
import { Field, TextInput } from '@/components/ui/Field';
import { AmountInput } from '@/components/ui/AmountInput';
import { confirmDialog } from '@/components/ui/Confirm';
import { CategoryEditor } from '@/components/tx/CategoryEditor';
import type { Wallet } from '@/lib/types';
import { useWalletBalances, useWallets } from '@/hooks/useWallets';
import { ROLE_LABEL } from '@/lib/wallets';
import { setWalletViewer } from '@/store/app';
import { Toggle } from '@/components/ui/Toggle';
import { ViewOnlyBadge, WalletIcon } from '@/components/wallet/WalletUI';
import { WalletForm } from '@/components/wallet/WalletForm';
import { DeviceIcon, DeviceNameSheet } from './Profile';
import { copyCode, shareCode } from './Onboarding';
import { ExportSheet } from './Reports';

function Block({ title, sub, children, id }: { title: string; sub?: string; children: React.ReactNode; id?: string }) {
  return (
    <Card className="p-5 sm:p-6">
      <h2 id={id} className="text-[17px] font-bold tracking-tight">{title}</h2>
      {sub && <p className="mt-0.5 text-[13.5px] text-ink-2">{sub}</p>}
      <div className="mt-5">{children}</div>
    </Card>
  );
}

export function Settings() {
  return (
    <div className="space-y-5">
      <PageHeader title="Pengaturan" />
      <WalletsSection />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="space-y-5">
          <RoomSection />
          <DevicesSection />
          <SecurityNotes />
        </div>
        <div className="space-y-5">
          <DataSection />
          <NotificationSection />
          <AppearanceSection />
          <LeakSection />
        </div>
      </div>
      <CategoriesSection />
      <DangerSection />
    </div>
  );
}

// ---------------------------------------------------------------------------

function WalletsSection() {
  const { visible, role } = useWallets();
  const balances = useWalletBalances();
  const people = useApp((s) => s.people);
  const access = useApp((s) => s.walletAccess);
  const { person: me } = useMe();
  const [form, setForm] = useState<{ wallet: Wallet | null } | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    if (window.location.hash === '#wallet') setTimeout(() => document.getElementById('wallet')?.scrollIntoView({ behavior: 'smooth' }), 200);
  }, []);

  const ownerLabel = (w: Wallet) => (w.kind === 'shared' ? 'Bersama' : `Milik ${people.find((p) => p.id === w.owner_person_id)?.name ?? '—'}`);
  const others = people.filter((p) => p.id !== me?.id);

  const toggleViewer = async (w: Wallet, personId: string, visibleTo: boolean) => {
    const key = `${w.id}:${personId}`;
    setBusyKey(key);
    try {
      await setWalletViewer(w.id, personId, visibleTo);
      toast(visibleTo ? 'Wallet bisa dilihat (VIEW ONLY)' : 'Wallet disembunyikan', 'success');
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <Card className="scroll-mt-20 p-5 sm:p-6">
      <div id="wallet" className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[17px] font-bold tracking-tight">Wallet</h2>
          <p className="mt-0.5 text-[13.5px] text-ink-2">Setiap uang ada di wallet. Hak akses diatur per wallet dan dicek langsung di database.</p>
        </div>
        <Button size="sm" onClick={() => setForm({ wallet: null })} icon={<Plus className="size-4" />}>Tambah Wallet</Button>
      </div>
      <ul className="mt-4 grid gap-3 md:grid-cols-2">
        {visible.map((w) => {
          const r = role(w.id);
          const canEdit = r === 'owner' || r === 'shared';
          return (
            <li key={w.id} className={clsx('rounded-2xl border border-line p-4', !w.active && 'opacity-60')}>
              <div className="flex items-center gap-3">
                <WalletIcon wallet={w} size={42} />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5">
                    <span className="truncate text-[15px] font-bold">{w.name}</span>
                    {r === 'viewer' && <ViewOnlyBadge />}
                  </p>
                  <p className="text-[12.5px] text-ink-2">
                    {ownerLabel(w)} · {r ? ROLE_LABEL[r] : '—'}{!w.active ? ' · Nonaktif' : ''}
                  </p>
                </div>
                <span className="tnum text-[14.5px] font-bold">{formatRp(balances.get(w.id)?.balance ?? 0)}</span>
                {canEdit && <IconButton label={`Ubah ${w.name}`} className="size-9" onClick={() => setForm({ wallet: w })}><Pencil className="size-4" /></IconButton>}
              </div>
              {w.description && <p className="mt-2 text-[13px] text-ink-3">{w.description}</p>}
              {r === 'owner' && w.kind === 'personal' && others.length > 0 && (
                <div className="mt-3 space-y-2 border-t border-line pt-3">
                  {others.map((p) => {
                    const sees = access.some((a) => a.wallet_id === w.id && a.person_id === p.id);
                    return (
                      <div key={p.id} className={clsx(busyKey === `${w.id}:${p.id}` && 'pointer-events-none opacity-60')}>
                        <Toggle checked={sees} onChange={(v) => toggleViewer(w, p.id, v)}
                          label={`${p.name} boleh melihat`}
                          hint={sees ? 'VIEW ONLY: bisa melihat saldo & transaksi, tidak bisa mengubah.' : 'Wallet ini disembunyikan dari pasangan.'} />
                      </div>
                    );
                  })}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <WalletForm open={form !== null} onClose={() => setForm(null)} wallet={form?.wallet ?? null} />
    </Card>
  );
}

function RoomSection() {
  const room = useApp((s) => s.room);
  const code = useApp((s) => s.accessCode);
  const { isAdmin } = useMe();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(room?.name ?? '');
  const [busy, setBusy] = useState(false);

  const rotate = async () => {
    const ok = await confirmDialog({
      title: 'Buat kode akses baru?',
      body: 'Kode lama langsung tidak berlaku. Perangkat yang sudah terhubung tidak terpengaruh. Bagikan kode baru hanya ke orang yang kamu percaya.',
      confirmLabel: 'Buat kode baru',
    });
    if (!ok) return;
    try { await rotateCode(); toast('Kode akses baru dibuat', 'success'); } catch (e) { toast(errorMessage(e), 'error'); }
  };

  return (
    <Block title="Finance Room" sub="Ruang bersama kalian">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[12.5px] text-ink-3">Nama ruang</p>
          <p className="truncate text-[16px] font-bold">{room?.name}</p>
        </div>
        {isAdmin && <Button size="sm" variant="ghost" onClick={() => { setName(room?.name ?? ''); setEditing(true); }} icon={<Pencil className="size-4" />}>Ubah</Button>}
      </div>
      <div className="mt-5 rounded-[20px] bg-brand p-5 text-on-brand">
        <p className="flex items-center gap-1.5 text-[12.5px] text-on-brand-2"><KeyRound className="size-3.5" /> Kode akses</p>
        <p className="mt-1 select-all whitespace-nowrap text-[clamp(18px,5.6vw,24px)] font-extrabold tracking-[0.05em]">{code ?? '—'}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button size="sm" variant="accent" disabled={!code} onClick={() => code && copyCode(code)} icon={<Copy className="size-4" />}>Salin kode</Button>
          <Button size="sm" className="bg-white/12 text-on-brand hover:bg-white/20 dark:bg-white/12 dark:text-on-brand" disabled={!code} onClick={() => code && room && shareCode(room.name, code)} icon={<Share2 className="size-4" />}>Bagikan kode</Button>
          {isAdmin && <Button size="sm" className="bg-white/12 text-on-brand hover:bg-white/20 dark:bg-white/12 dark:text-on-brand" onClick={rotate} icon={<RotateCcw className="size-4" />}>Kode baru</Button>}
        </div>
      </div>
      <Sheet open={editing} onClose={() => setEditing(false)} title="Ubah nama ruang" labelledBy="rname-title"
        footer={<Button block size="lg" loading={busy} disabled={!name.trim()} onClick={async () => {
          setBusy(true);
          try { await updateRoom({ name: name.trim() }); toast('Nama ruang diperbarui', 'success'); setEditing(false); } catch (e) { toast(errorMessage(e), 'error'); } finally { setBusy(false); }
        }}>Simpan</Button>}>
        <Field label="Nama ruang" htmlFor="rname"><TextInput id="rname" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
      </Sheet>
    </Block>
  );
}

function DevicesSection() {
  const devices = useApp((s) => s.devices);
  const people = useApp((s) => s.people);
  const uid = useApp((s) => s.uid);
  const { isAdmin } = useMe();
  const [renaming, setRenaming] = useState<Device | null>(null);
  const [showRevoked, setShowRevoked] = useState(false);
  const active = devices.filter((d) => !d.revoked_at).sort((a, b) => (a.device_id === uid ? -1 : b.device_id === uid ? 1 : a.joined_at.localeCompare(b.joined_at)));
  const revoked = devices.filter((d) => d.revoked_at);

  const revoke = async (d: Device) => {
    const ok = await confirmDialog({
      title: `Cabut akses ${d.device_name}?`,
      body: 'Perangkat ini langsung tidak bisa membuka ruang lagi. Kode akses juga akan diganti agar perangkat tersebut tidak bisa bergabung kembali dengan kode lama.',
      confirmLabel: 'Cabut akses',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await revokeDevice(d.id);
      await rotateCode();
      toast(`Akses ${d.device_name} dicabut dan kode baru dibuat`, 'success');
    } catch (e) { toast(errorMessage(e), 'error'); }
  };

  const toggleRole = async (d: Device) => {
    try {
      await setDeviceRole(d.id, d.role === 'admin' ? 'member' : 'admin');
      toast(d.role === 'admin' ? `${d.device_name} sekarang anggota` : `${d.device_name} sekarang admin`, 'success');
    } catch (e) { toast(errorMessage(e), 'error'); }
  };

  return (
    <Block title="Kelola perangkat" sub={`${active.length} perangkat terhubung${isAdmin ? '' : '. Hanya admin yang bisa mencabut akses.'}`}>
      <ul className="-mx-1 divide-y divide-line">
        {active.map((d) => {
          const p = people.find((x) => x.id === d.person_id);
          const me = d.device_id === uid;
          return (
            <li key={d.id} className="flex flex-wrap items-center gap-3 px-1 py-3.5">
              <span className="flex size-11 items-center justify-center rounded-2xl bg-surface-3 text-ink-2"><DeviceIcon d={d} /></span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="break-words text-[15px] font-bold">{p?.name ?? '—'} — {d.device_name}</span>
                  {me && <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-bold text-brand dark:text-on-brand">Perangkat ini</span>}
                  {d.role === 'admin' && <span className="rounded-full bg-surface-3 px-2 py-0.5 text-[11px] font-bold text-ink-2">Admin</span>}
                </span>
                <span className="block text-[12.5px] text-ink-2">{PLATFORM_LABEL[d.platform]}, aktif {relativeTime(d.last_seen_at)}</span>
              </span>
              <span className="flex gap-1">
                {(me || isAdmin) && <IconButton label={`Ganti nama ${d.device_name}`} onClick={() => setRenaming(d)}><Pencil className="size-4" /></IconButton>}
                {isAdmin && !me && <IconButton label={d.role === 'admin' ? 'Jadikan anggota' : 'Jadikan admin'} onClick={() => toggleRole(d)}><ShieldCheck className={clsx('size-4', d.role === 'admin' && 'text-pos')} /></IconButton>}
                {isAdmin && !me && <Button size="sm" variant="danger" onClick={() => revoke(d)}>Cabut</Button>}
              </span>
            </li>
          );
        })}
      </ul>
      {revoked.length > 0 && (
        <div className="mt-3">
          <button className="text-[13px] font-semibold text-ink-2 hover:text-ink" onClick={() => setShowRevoked((v) => !v)}>
            {showRevoked ? 'Sembunyikan' : 'Lihat'} {revoked.length} perangkat yang sudah dicabut
          </button>
          {showRevoked && (
            <ul className="mt-2 space-y-1.5">
              {revoked.map((d) => (
                <li key={d.id} className="flex items-center gap-2 text-[13px] text-ink-3">
                  <DeviceIcon d={d} className="size-4" /> {d.device_name} — dicabut {fmt(d.revoked_at!, 'd MMM yyyy')}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <DeviceNameSheet open={renaming !== null} onClose={() => setRenaming(null)} device={renaming} />
    </Block>
  );
}

function SecurityNotes() {
  return (
    <Block title="Keamanan ruang" sub="Tanpa login, keamanan bergantung pada kode akses dan perangkat">
      <ul className="space-y-2.5 text-[14px] text-ink-2">
        <li className="flex gap-2.5"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-pos" /> Data hanya bisa dibaca perangkat yang terdaftar di ruang ini (Row Level Security di database).</li>
        <li className="flex gap-2.5"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-pos" /> Bagikan kode hanya ke pasanganmu. Jika kode tersebar, buat kode baru.</li>
        <li className="flex gap-2.5"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-pos" /> HP hilang? Cabut aksesnya dari perangkat lain, lalu buat kode baru.</li>
        <li className="flex gap-2.5"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-pos" /> Jadikan perangkat pasangan admin juga, supaya ruang tidak bergantung pada satu HP.</li>
      </ul>
    </Block>
  );
}

// ---------------------------------------------------------------------------

function DataSection() {
  const room = useApp((s) => s.room);
  const { isAdmin } = useMe();
  const [exportOpen, setExportOpen] = useState(false);
  const [backupOpen, setBackupOpen] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);
  return (
    <Block title="Data" sub="Ekspor, backup terenkripsi, dan pemulihan">
      <div className="grid grid-cols-1 gap-2">
        <Button variant="outline" onClick={() => setExportOpen(true)} icon={<FileDown className="size-4" />} className="justify-start">Ekspor CSV, Excel, atau PDF</Button>
        <Button variant="outline" onClick={() => setBackupOpen(true)} icon={<Download className="size-4" />} className="justify-start">Backup data (JSON terenkripsi)</Button>
        <Button variant="outline" disabled={!isAdmin} onClick={() => setRestoreOpen(true)} icon={<Upload className="size-4" />} className="justify-start">Restore dari backup{!isAdmin && ' (khusus admin)'}</Button>
      </div>
      <ExportSheet open={exportOpen} onClose={() => setExportOpen(false)} />
      <BackupSheet open={backupOpen} onClose={() => setBackupOpen(false)} roomName={room?.name ?? 'DUIT KITA'} />
      <RestoreSheet open={restoreOpen} onClose={() => setRestoreOpen(false)} />
    </Block>
  );
}

function BackupSheet({ open, onClose, roomName }: { open: boolean; onClose: () => void; roomName: string }) {
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const valid = pw.length >= 8 && pw === pw2;
  const run = async () => {
    setBusy(true);
    try {
      const payload = await collectBackup();
      const file = await encryptBackup(payload, pw, roomName);
      const blob = new Blob([JSON.stringify(file)], { type: 'application/json' });
      downloadBlob(blob, `duitkita-backup-${fmt(new Date(), 'yyyyMMdd-HHmm')}.json`);
      toast(`Backup dibuat: ${payload.transactions.length} transaksi`, 'success');
      setPw(''); setPw2('');
      onClose();
    } catch (e) {
      toast(errorMessage(e, 'Gagal membuat backup.'), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open={open} onClose={onClose} title="Backup data" labelledBy="backup-title"
      footer={<Button block size="lg" loading={busy} disabled={!valid} onClick={run}>Unduh backup terenkripsi</Button>}>
      <div className="space-y-5 pt-1">
        <p className="text-[14px] leading-relaxed text-ink-2">Backup berisi seluruh transaksi (termasuk yang dihapus), kategori, budget, tagihan rutin, dan anggota. File dienkripsi AES-256 di perangkat ini dengan kata sandi backup — kata sandi tidak dikirim ke mana pun.</p>
        <Field label="Kata sandi backup" htmlFor="bk-pw" hint="Minimal 8 karakter. Tanpa kata sandi ini, backup tidak bisa dibuka."><TextInput id="bk-pw" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
        <Field label="Ulangi kata sandi" htmlFor="bk-pw2" error={pw2 && pw !== pw2 ? 'Kata sandi tidak sama.' : undefined}><TextInput id="bk-pw2" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></Field>
      </div>
    </Sheet>
  );
}

function RestoreSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [file, setFile] = useState<EncryptedBackup | null>(null);
  const [fileName, setFileName] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const run = async () => {
    if (!file) return;
    setBusy(true);
    try {
      const payload = await decryptBackup(file, pw);
      const r = await restoreBackup(payload);
      toast(`Pemulihan selesai: ${r.transactions} transaksi baru, ${r.skipped} sudah ada (dilewati).`, 'success');
      onClose();
    } catch (e) {
      const msg = (e as Error).message === 'WRONG_PASSWORD' ? 'Kata sandi salah atau file rusak.' : errorMessage(e, 'Gagal memulihkan data.');
      toast(msg, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open={open} onClose={onClose} title="Restore dari backup" labelledBy="restore-title"
      footer={<Button block size="lg" loading={busy} disabled={!file || !pw} onClick={run}>Pulihkan data</Button>}>
      <div className="space-y-5 pt-1">
        <p className="text-[14px] leading-relaxed text-ink-2">Data dari backup digabungkan ke ruang ini. Transaksi yang sudah ada dilewati, jadi restore berkali-kali tidak membuat data ganda.</p>
        <input ref={ref} type="file" accept="application/json,.json" className="sr-only" onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          try {
            const parsed = JSON.parse(await f.text()) as EncryptedBackup;
            if (parsed.format !== 'duitkita-backup') throw new Error();
            setFile(parsed);
            setFileName(`${f.name} — ${parsed.room_name}, ${fmt(parsed.created_at, 'd MMM yyyy HH.mm')}`);
          } catch {
            toast('File ini bukan backup DUIT KITA.', 'error');
          }
        }} />
        <Button block variant="outline" onClick={() => ref.current?.click()} icon={<Upload className="size-4" />}>{file ? 'Ganti file' : 'Pilih file backup (.json)'}</Button>
        {fileName && <p className="rounded-xl bg-surface-2 px-3 py-2 text-[13px] text-ink-2">{fileName}</p>}
        <Field label="Kata sandi backup" htmlFor="rs-pw"><TextInput id="rs-pw" type="password" autoComplete="off" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
      </div>
    </Sheet>
  );
}

function NotificationSection() {
  const [perm, setPerm] = useState(notificationPermission());
  return (
    <Block title="Notifikasi" sub="Transaksi baru dari pasangan, budget hampir habis, tagihan jatuh tempo">
      <div className="flex items-center gap-3">
        <span className="flex size-10 items-center justify-center rounded-2xl bg-surface-3"><Bell className="size-5 text-ink-2" /></span>
        <p className="flex-1 text-[14px] text-ink-2">
          {perm === 'granted' ? 'Notifikasi browser aktif.' : perm === 'denied' ? 'Notifikasi diblokir di browser. Aktifkan lewat pengaturan situs.' : perm === 'unsupported' ? 'Browser ini tidak mendukung notifikasi. Notifikasi tetap tampil di dalam aplikasi.' : 'Notifikasi tetap tampil di dalam aplikasi. Izinkan notifikasi browser agar muncul saat aplikasi di latar belakang.'}
        </p>
      </div>
      {perm === 'default' && (
        <Button className="mt-4" size="sm" onClick={async () => setPerm(await requestNotificationPermission())}>Izinkan notifikasi</Button>
      )}
    </Block>
  );
}

function AppearanceSection() {
  const [theme, setTheme] = useTheme();
  const [prompt, setPrompt] = useState<any>(null);
  useEffect(() => {
    const fn = (e: Event) => { e.preventDefault(); setPrompt(e); };
    window.addEventListener('beforeinstallprompt', fn);
    return () => window.removeEventListener('beforeinstallprompt', fn);
  }, []);
  const standalone = window.matchMedia('(display-mode: standalone)').matches;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  return (
    <Block title="Tampilan & aplikasi">
      <Field label="Tema">
        <Segmented value={theme} onChange={setTheme} options={[{ value: 'system', label: 'Ikuti sistem' }, { value: 'light', label: 'Terang' }, { value: 'dark', label: <span className="inline-flex items-center gap-1"><Moon className="size-3.5" /> Gelap</span> }]} />
      </Field>
      {!standalone && (
        <div className="mt-5 flex items-start gap-3 rounded-2xl bg-surface-2 p-4">
          <Smartphone className="mt-0.5 size-5 shrink-0 text-ink-2" />
          <div className="text-[14px] text-ink-2">
            <p className="font-semibold text-ink">Pasang sebagai aplikasi</p>
            {prompt ? (
              <Button size="sm" className="mt-2" onClick={async () => { prompt.prompt(); await prompt.userChoice; setPrompt(null); }}>Tambahkan ke layar utama</Button>
            ) : ios ? (
              <p className="mt-0.5">Di Safari, ketuk tombol Bagikan lalu pilih “Add to Home Screen”.</p>
            ) : (
              <p className="mt-0.5">Buka menu browser (⋮) lalu pilih “Tambahkan ke layar utama” atau “Install app”.</p>
            )}
          </div>
        </div>
      )}
    </Block>
  );
}

function LeakSection() {
  const room = useApp((s) => s.room);
  const { isAdmin } = useMe();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(room?.leak_threshold ?? 50000);
  return (
    <Block title="Bocor halus" sub="Batas nominal yang dianggap pengeluaran kecil">
      <div className="flex items-center justify-between">
        <p className="tnum text-[18px] font-bold">≤ {formatRp(room?.leak_threshold ?? 50000)}</p>
        {isAdmin && <Button size="sm" variant="ghost" onClick={() => { setValue(room?.leak_threshold ?? 50000); setOpen(true); }} icon={<Pencil className="size-4" />}>Ubah</Button>}
      </div>
      <Sheet open={open} onClose={() => setOpen(false)} title="Batas pengeluaran kecil" labelledBy="leak-title"
        footer={<Button block size="lg" disabled={!isValidAmount(value) || value < 1000 || value > 10_000_000} onClick={async () => {
          try { await updateRoom({ leak_threshold: value }); toast('Batas diperbarui', 'success'); setOpen(false); } catch (e) { toast(errorMessage(e), 'error'); }
        }}>Simpan</Button>}>
        <AmountInput value={value} onChange={setValue} quick={false} />
        <p className="mt-3 text-[13.5px] text-ink-2">Transaksi di bawah atau sama dengan nominal ini dianalisis di fitur Bocor Halus.</p>
      </Sheet>
    </Block>
  );
}

// ---------------------------------------------------------------------------

function CategoriesSection() {
  const [kind, setKind] = useState<'expense' | 'income'>('expense');
  const tree = useCategoryTree(kind, true);
  const [editor, setEditor] = useState<{ parent: Category | null; category: Category | null } | null>(null);
  const archive = async (c: Category) => {
    try { await saveCategory({ ...c, archived: !c.archived }); toast(c.archived ? 'Kategori diaktifkan lagi' : 'Kategori diarsipkan'); } catch (e) { toast(errorMessage(e), 'error'); }
  };
  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[17px] font-bold tracking-tight">Kategori</h2>
          <p className="mt-0.5 text-[13.5px] text-ink-2">Kategori yang diarsipkan disembunyikan dari form, transaksi lamanya tetap aman.</p>
        </div>
        <div className="flex gap-2">
          <Segmented size="sm" value={kind} onChange={setKind} options={[{ value: 'expense', label: 'Pengeluaran' }, { value: 'income', label: 'Pendapatan' }]} />
          <Button size="sm" onClick={() => setEditor({ parent: null, category: null })} icon={<Plus className="size-4" />}>Baru</Button>
        </div>
      </div>
      <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {tree.map(({ parent, children }) => (
          <div key={parent.id} className={clsx('rounded-2xl border border-line p-4', parent.archived && 'opacity-55')}>
            <div className="flex items-center gap-2">
              <span className="text-[20px]" aria-hidden>{parent.icon}</span>
              <span className="flex-1 truncate font-bold">{parent.name}</span>
              <IconButton label={`Ubah ${parent.name}`} className="size-8" onClick={() => setEditor({ parent: null, category: parent })}><Pencil className="size-3.5" /></IconButton>
              <IconButton label={parent.archived ? `Aktifkan ${parent.name}` : `Arsipkan ${parent.name}`} className="size-8" onClick={() => archive(parent)}><Archive className="size-3.5" /></IconButton>
            </div>
            {kind === 'expense' && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {children.map((c) => (
                  <button key={c.id} onClick={() => setEditor({ parent, category: c })}
                    className={clsx('rounded-full border border-line px-2.5 py-1 text-[12.5px] font-semibold hover:border-ink-3', c.archived && 'line-through opacity-60')}>
                    {c.name}
                  </button>
                ))}
                <button onClick={() => setEditor({ parent, category: null })} className="rounded-full border border-dashed border-line-2 px-2.5 py-1 text-[12.5px] font-semibold text-ink-2 hover:text-ink">+ Sub</button>
              </div>
            )}
          </div>
        ))}
      </div>
      <CategoryEditor
        open={editor !== null}
        onClose={() => setEditor(null)}
        kind={kind}
        parent={editor?.category ? null : editor?.parent ?? null}
        category={editor?.category ?? null}
      />
    </Card>
  );
}

function DangerSection() {
  const { isAdmin } = useMe();
  const devices = useApp((s) => s.devices);
  const activeCount = devices.filter((d) => !d.revoked_at).length;
  const adminCount = devices.filter((d) => !d.revoked_at && d.role === 'admin').length;
  const [busy, setBusy] = useState(false);
  const leave = async () => {
    if (isAdmin && adminCount <= 1 && activeCount > 1) {
      toast('Jadikan perangkat lain admin terlebih dahulu sebelum keluar.', 'warn');
      return;
    }
    const ok = await confirmDialog({
      title: 'Keluar dari ruang di perangkat ini?',
      body: 'Data tetap aman di cloud. Untuk masuk lagi, perangkat ini perlu kode akses terbaru.',
      confirmLabel: 'Keluar dari ruang',
      tone: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    try { await leaveRoom(); } catch (e) { toast(errorMessage(e), 'error'); setBusy(false); }
  };
  return (
    <Card className="flex flex-wrap items-center justify-between gap-3 p-5 sm:p-6">
      <div>
        <h2 className="text-[16px] font-bold">Keluar dari ruang</h2>
        <p className="mt-0.5 text-[13.5px] text-ink-2">Melepas perangkat ini dari ruang. Data bersama tidak dihapus.</p>
      </div>
      <Button variant="danger" loading={busy} onClick={leave} icon={<LogOut className="size-4" />}>Keluar</Button>
    </Card>
  );
}
