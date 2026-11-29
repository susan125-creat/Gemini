import { useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { ArrowLeft, Check, Copy, Share2, ShieldCheck, UserPlus } from 'lucide-react';
import { createRoom, enterRoom, joinRoom, previewRoom, toast, useApp } from '@/store/app';
import { detectDevice, suggestDeviceName } from '@/lib/device';
import { errorMessage } from '@/lib/errors';
import { Button } from '@/components/ui/Button';
import { Field, TextInput } from '@/components/ui/Field';
import { LogoMark } from '@/components/ui/Logo';
import { Avatar } from '@/components/ui/Avatar';

type Step = { kind: 'welcome' } | { kind: 'create' } | { kind: 'join'; code?: string } | { kind: 'created'; roomId: string; code: string; roomName: string };

/** Format kode saat diketik: dk8f4k29mx71qp → DK-8F4K-29MX-71QP */
export function formatCode(raw: string): string {
  let c = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (c.startsWith('DK')) c = c.slice(2);
  c = c.slice(0, 12);
  const parts = [c.slice(0, 4), c.slice(4, 8), c.slice(8, 12)].filter(Boolean);
  return parts.length ? `DK-${parts.join('-')}` : '';
}

export function shareLink(code: string) {
  return `${window.location.origin}/?gabung=${encodeURIComponent(code)}`;
}

export function shareText(roomName: string, code: string) {
  return `Yuk kelola keuangan bareng di DUIT KITA 💚\n\nRuang: ${roomName}\nKode ruang: ${code}\n\nBuka ${shareLink(code)} lalu pilih "Gabung Ruang".`;
}

export async function shareCode(roomName: string, code: string) {
  const text = shareText(roomName, code);
  if (navigator.share) {
    try {
      await navigator.share({ title: 'Kode ruang DUIT KITA', text });
      return;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
  }
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
}

export async function copyCode(code: string) {
  try {
    await navigator.clipboard.writeText(code);
    toast('Kode disalin', 'success');
  } catch {
    toast('Tidak bisa menyalin otomatis. Tekan lama pada kode untuk menyalin.', 'warn');
  }
}

export function Onboarding() {
  const phase = useApp((s) => s.phase);
  const revokedReason = useApp((s) => s.revokedReason);
  const [step, setStep] = useState<Step>(() => {
    const code = new URLSearchParams(window.location.search).get('gabung');
    return code ? { kind: 'join', code: formatCode(code) } : { kind: 'welcome' };
  });

  useEffect(() => {
    if (new URLSearchParams(window.location.search).has('gabung')) window.history.replaceState(null, '', '/');
  }, []);

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[1.05fr_1fr]">
      <BrandPanel />
      <div className="flex min-h-dvh flex-col px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1.25rem,env(safe-area-inset-top))] sm:px-10 lg:min-h-0 lg:justify-center lg:py-12">
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col lg:flex-none">
          {phase === 'revoked' && step.kind === 'welcome' && (
            <div className="mb-5 rounded-2xl bg-danger-soft px-4 py-3 text-[14px] font-medium text-danger" role="alert">
              {revokedReason} Minta kode baru ke admin ruang jika ini keliru.
            </div>
          )}
          {step.kind === 'welcome' && <Welcome onCreate={() => setStep({ kind: 'create' })} onJoin={() => setStep({ kind: 'join' })} />}
          {step.kind === 'create' && <CreateRoom onBack={() => setStep({ kind: 'welcome' })} onCreated={(roomId, code, roomName) => setStep({ kind: 'created', roomId, code, roomName })} />}
          {step.kind === 'join' && <JoinRoom initialCode={step.code} onBack={() => setStep({ kind: 'welcome' })} />}
          {step.kind === 'created' && <RoomCreated {...step} />}
        </div>
      </div>
    </div>
  );
}

function BrandPanel() {
  return (
    <div className="relative hidden overflow-hidden bg-brand text-on-brand lg:flex lg:flex-col lg:justify-between lg:p-12">
      <div className="flex items-center gap-3">
        <LogoMark size={26} inverted />
        <span className="text-[17px] font-extrabold tracking-[0.04em]">DUIT KITA</span>
      </div>
      <div className="relative z-10 max-w-md">
        <p className="text-[44px] font-extrabold leading-[1.05] tracking-tight">Uang jelas,<br />hubungan tenang.</p>
        <p className="mt-5 text-[16px] leading-relaxed text-on-brand-2">
          Satu buku kas untuk berdua. Setiap pendapatan dan pengeluaran langsung muncul di HP pasangan — tanpa akun, tanpa password.
        </p>
      </div>
      <ul className="relative z-10 grid grid-cols-3 gap-6 text-[13px] text-on-brand-2">
        <li><span className="block text-[15px] font-bold text-on-brand">Realtime</span>Tersinkron di semua perangkat</li>
        <li><span className="block text-[15px] font-bold text-on-brand">Privat</span>Hanya perangkat yang kalian izinkan</li>
        <li><span className="block text-[15px] font-bold text-on-brand">Jujur</span>Setiap perubahan tercatat</li>
      </ul>
      <svg className="pointer-events-none absolute -right-40 top-1/2 h-[560px] w-[760px] -translate-y-1/2 opacity-[0.09]" viewBox="0 0 58 40" aria-hidden>
        <circle cx="20" cy="20" r="18" fill="currentColor" />
        <circle cx="38" cy="20" r="16.5" fill="none" stroke="currentColor" strokeWidth="2" />
      </svg>
    </div>
  );
}

function Welcome({ onCreate, onJoin }: { onCreate: () => void; onJoin: () => void }) {
  return (
    <div className="flex flex-1 flex-col">
      <div className="flex flex-1 flex-col justify-center py-10 lg:py-0">
        <LogoMark size={40} className="lg:hidden" />
        <h1 className="mt-7 text-[44px] font-extrabold leading-none tracking-[-0.02em] lg:mt-0 lg:text-[40px]">DUIT KITA</h1>
        <p className="mt-4 max-w-xs text-[17px] leading-relaxed text-ink-2">Kelola uang bareng, lebih transparan, lebih teratur.</p>
      </div>
      <div className="space-y-3 lg:mt-10">
        <button onClick={onCreate} className="group flex w-full items-center gap-4 rounded-[24px] bg-brand p-5 text-left text-on-brand transition active:scale-[0.99] dark:bg-on-brand dark:text-brand">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-white/10 dark:bg-brand/10"><ShieldCheck className="size-6" /></span>
          <span>
            <span className="block text-[18px] font-bold">Buat Ruang</span>
            <span className="block text-[13.5px] opacity-75">Untuk orang pertama. Kamu akan dapat kode untuk pasangan.</span>
          </span>
        </button>
        <button onClick={onJoin} className="group flex w-full items-center gap-4 rounded-[24px] border border-line-2 bg-surface p-5 text-left transition hover:border-ink-3 active:scale-[0.99]">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-surface-3"><UserPlus className="size-6" /></span>
          <span>
            <span className="block text-[18px] font-bold">Gabung Ruang</span>
            <span className="block text-[13.5px] text-ink-2">Sudah punya kode dari pasangan? Masuk di sini.</span>
          </span>
        </button>
        <p className="pt-3 text-center text-[13px] text-ink-3">Tanpa akun, email, atau password. Perangkat ini diingat secara aman.</p>
      </div>
    </div>
  );
}

function BackHeader({ onBack, title, sub }: { onBack: () => void; title: string; sub: string }) {
  return (
    <div className="mb-7">
      <button onClick={onBack} className="-ml-2 mb-6 inline-flex items-center gap-1.5 rounded-xl px-2 py-1.5 text-[14px] font-semibold text-ink-2 hover:bg-surface-3 hover:text-ink">
        <ArrowLeft className="size-4" /> Kembali
      </button>
      <h1 className="text-[28px] font-extrabold tracking-tight">{title}</h1>
      <p className="mt-1.5 text-[15px] text-ink-2">{sub}</p>
    </div>
  );
}

function CreateRoom({ onBack, onCreated }: { onBack: () => void; onCreated: (roomId: string, code: string, roomName: string) => void }) {
  const info = useMemo(() => detectDevice(), []);
  const [roomName, setRoomName] = useState('');
  const [name, setName] = useState('');
  const [deviceName, setDeviceName] = useState(info.label);
  const [deviceTouched, setDeviceTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);

  useEffect(() => {
    if (!deviceTouched) setDeviceName(suggestDeviceName(name, info));
  }, [name, deviceTouched, info]);

  const valid = roomName.trim() && name.trim() && deviceName.trim();
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!valid) return;
    setBusy(true);
    try {
      const r = await createRoom(roomName.trim(), name.trim(), deviceName.trim());
      onCreated(r.room_id, r.access_code, roomName.trim());
    } catch (err) {
      toast(errorMessage(err, 'Gagal membuat ruang. Coba lagi.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-1 flex-col" noValidate>
      <BackHeader onBack={onBack} title="Buat ruang" sub="Ruang adalah buku kas bersama kalian. Kamu akan menjadi admin ruang ini." />
      <div className="space-y-5">
        <Field label="Nama ruang" htmlFor="room-name" error={tried && !roomName.trim() ? 'Isi nama ruang.' : undefined}>
          <TextInput id="room-name" value={roomName} onChange={(e) => setRoomName(e.target.value)} maxLength={60} placeholder="Keuangan Ikhsan & Alya" autoFocus autoComplete="off" />
        </Field>
        <Field label="Nama kamu" htmlFor="person-name" error={tried && !name.trim() ? 'Isi nama kamu.' : undefined} hint="Ditampilkan sebagai “Dicatat oleh …” di setiap transaksi.">
          <TextInput id="person-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="Ikhsan" autoComplete="given-name" />
        </Field>
        <Field label="Nama perangkat ini" htmlFor="device-name" hint={`Terdeteksi: ${info.label}`}>
          <TextInput id="device-name" value={deviceName} onChange={(e) => { setDeviceName(e.target.value); setDeviceTouched(true); }} maxLength={40} />
        </Field>
      </div>
      <div className="mt-auto pt-8">
        <Button type="submit" block size="lg" loading={busy}>Buat ruang</Button>
      </div>
    </form>
  );
}

function RoomCreated({ roomId, code, roomName }: { roomId: string; code: string; roomName: string }) {
  const [entering, setEntering] = useState(false);
  const [copied, setCopied] = useState(false);
  const go = async () => {
    setEntering(true);
    try {
      await enterRoom(roomId);
    } catch (e) {
      toast(errorMessage(e), 'error');
      setEntering(false);
    }
  };
  return (
    <div className="flex flex-1 flex-col pt-6">
      <span className="flex size-12 items-center justify-center rounded-2xl bg-ok-soft text-pos"><Check className="size-6" strokeWidth={3} /></span>
      <h1 className="mt-5 text-[28px] font-extrabold tracking-tight">Ruang berhasil dibuat</h1>
      <p className="mt-1 text-[15px] text-ink-2">{roomName}</p>

      <div className="mt-7 rounded-[24px] bg-brand p-6 text-on-brand">
        <p className="text-[13px] font-medium text-on-brand-2">Kode ruang</p>
        <p className="mt-2 select-all whitespace-nowrap text-[clamp(19px,6.2vw,32px)] font-extrabold tracking-[0.05em]" aria-label={`Kode ruang ${code.split('').join(' ')}`}>{code}</p>
        <div className="mt-5 grid grid-cols-2 gap-2">
          <Button variant="accent" onClick={async () => { await copyCode(code); setCopied(true); }} icon={copied ? <Check className="size-4" /> : <Copy className="size-4" />}>
            {copied ? 'Tersalin' : 'Salin kode'}
          </Button>
          <Button className="bg-white/12 text-on-brand hover:bg-white/20 dark:bg-white/12 dark:text-on-brand" onClick={() => shareCode(roomName, code)} icon={<Share2 className="size-4" />}>Bagikan kode</Button>
        </div>
      </div>

      <ol className="mt-7 space-y-3 text-[14.5px] text-ink-2">
        {['Kirim kode ini ke pasanganmu lewat WhatsApp atau media lain.', 'Pasangan membuka DUIT KITA lalu memilih Gabung Ruang.', 'Setelah kode dimasukkan, kalian langsung terhubung — tanpa login.'].map((t, i) => (
          <li key={i} className="flex gap-3">
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-surface-3 text-[12px] font-bold text-ink">{i + 1}</span>
            <span>{t}</span>
          </li>
        ))}
      </ol>
      <p className="mt-5 rounded-2xl bg-surface-3 px-4 py-3 text-[13px] text-ink-2">Simpan kode ini baik-baik. Siapa pun yang punya kode bisa bergabung, jadi bagikan hanya ke pasanganmu. Kamu bisa membuat kode baru kapan saja di Pengaturan.</p>
      <div className="mt-auto pt-8">
        <Button block size="lg" loading={entering} onClick={go}>Masuk ke dashboard</Button>
      </div>
    </div>
  );
}

function JoinRoom({ onBack, initialCode }: { onBack: () => void; initialCode?: string }) {
  const info = useMemo(() => detectDevice(), []);
  const [code, setCode] = useState(initialCode ?? '');
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof previewRoom>> | null>(null);
  const [checking, setChecking] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [personId, setPersonId] = useState<string | 'new' | null>(null);
  const [name, setName] = useState('');
  const [deviceName, setDeviceName] = useState(info.label);
  const [deviceTouched, setDeviceTouched] = useState(false);
  const [busy, setBusy] = useState(false);

  const complete = /^DK-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code);

  useEffect(() => {
    setPreview(null);
    setCodeError(null);
    setPersonId(null);
    if (!complete) return;
    let alive = true;
    setChecking(true);
    previewRoom(code)
      .then((p) => {
        if (!alive) return;
        if (p.revoked) setCodeError('Perangkat ini sudah dikeluarkan dari ruang tersebut oleh admin.');
        setPreview(p);
        setPersonId(p.people.length === 0 ? 'new' : null);
      })
      .catch((e) => alive && setCodeError(errorMessage(e)))
      .finally(() => alive && setChecking(false));
    return () => { alive = false; };
  }, [code, complete]);

  const chosen = preview?.people.find((p) => p.id === personId);
  const effectiveName = personId === 'new' ? name : chosen?.name ?? '';
  useEffect(() => {
    if (!deviceTouched) setDeviceName(suggestDeviceName(effectiveName, info));
  }, [effectiveName, deviceTouched, info]);

  const canJoin = preview && !preview.revoked && personId && (personId !== 'new' || name.trim()) && deviceName.trim();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canJoin) return;
    setBusy(true);
    try {
      await joinRoom(code, personId === 'new' ? null : personId, personId === 'new' ? name.trim() : '', deviceName.trim());
      toast(`Bergabung ke ${preview!.room_name}`, 'success');
    } catch (err) {
      toast(errorMessage(err), 'error');
      setBusy(false);
    }
  };

  if (preview?.already_member) {
    return (
      <div className="flex flex-1 flex-col">
        <BackHeader onBack={onBack} title="Kamu sudah terhubung" sub={`Perangkat ini sudah menjadi anggota ${preview.room_name}.`} />
        <div className="mt-auto"><Button block size="lg" loading={busy} onClick={async () => { setBusy(true); await joinRoom(code, null, 'x', deviceName || info.label).catch((e) => { toast(errorMessage(e), 'error'); setBusy(false); }); }}>Buka ruang</Button></div>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-1 flex-col" noValidate>
      <BackHeader onBack={onBack} title="Gabung ruang" sub="Masukkan kode ruang yang dikirim pasanganmu." />
      <div className="space-y-5">
        <Field label="Kode ruang" htmlFor="join-code" error={codeError ?? undefined} hint={checking ? 'Memeriksa kode…' : preview ? undefined : 'Format: DK-XXXX-XXXX-XXXX'}>
          <TextInput
            id="join-code"
            value={code}
            onChange={(e) => setCode(formatCode(e.target.value))}
            placeholder="DK-8F4K-29MX-71QP"
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            autoFocus={!initialCode}
            className="text-[20px] font-bold tracking-[0.08em] placeholder:font-semibold placeholder:tracking-[0.08em]"
          />
        </Field>

        {preview && !preview.revoked && (
          <div className="animate-pop-in space-y-5">
            <div className="rounded-2xl border border-line bg-surface p-4">
              <p className="text-[12.5px] font-medium text-ink-3">Ruang ditemukan</p>
              <p className="mt-0.5 text-[17px] font-bold">{preview.room_name}</p>
            </div>
            <Field label="Siapa kamu?">
              <div className="grid grid-cols-2 gap-2">
                {preview.people.map((p) => (
                  <button key={p.id} type="button" onClick={() => setPersonId(p.id)} aria-pressed={personId === p.id}
                    className={clsx('flex items-center gap-2.5 rounded-2xl border p-3 text-left transition', personId === p.id ? 'border-ink bg-surface shadow-[0_0_0_1px_var(--ink)]' : 'border-line bg-surface-2')}>
                    <Avatar person={p} size={32} />
                    <span className="min-w-0">
                      <span className="block truncate text-[14.5px] font-bold">{p.name}</span>
                      <span className="block text-[12px] text-ink-3">Perangkat tambahan</span>
                    </span>
                  </button>
                ))}
                <button type="button" onClick={() => setPersonId('new')} aria-pressed={personId === 'new'}
                  className={clsx('flex items-center gap-2.5 rounded-2xl border border-dashed p-3 text-left transition', personId === 'new' ? 'border-ink bg-surface shadow-[0_0_0_1px_var(--ink)]' : 'border-line-2')}>
                  <span className="flex size-8 items-center justify-center rounded-full bg-surface-3"><UserPlus className="size-4" /></span>
                  <span className="text-[14.5px] font-bold">Orang baru</span>
                </button>
              </div>
            </Field>
            {personId === 'new' && (
              <Field label="Nama kamu" htmlFor="join-name">
                <TextInput id="join-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="Alya" autoFocus autoComplete="given-name" />
              </Field>
            )}
            {personId && (
              <Field label="Nama perangkat ini" htmlFor="join-device" hint={`Terdeteksi: ${info.label}`}>
                <TextInput id="join-device" value={deviceName} onChange={(e) => { setDeviceName(e.target.value); setDeviceTouched(true); }} maxLength={40} />
              </Field>
            )}
          </div>
        )}
      </div>
      <div className="mt-auto pt-8">
        <Button type="submit" block size="lg" loading={busy} disabled={!canJoin}>Gabung</Button>
      </div>
    </form>
  );
}
