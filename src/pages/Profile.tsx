import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { Activity, BarChart3, Camera, ChevronRight, CalendarDays, Laptop, Monitor, Pencil, Settings, Smartphone, Tablet } from 'lucide-react';
import { renameDevice, toast, updatePerson, uploadImage, useApp } from '@/store/app';
import { useMe } from '@/hooks/useRoom';
import { AVATAR_EMOJIS, AVATAR_TONES } from '@/lib/constants';
import { PLATFORM_LABEL } from '@/lib/device';
import { fmtLongDate, relativeTime } from '@/lib/dates';
import { errorMessage } from '@/lib/errors';
import type { Device } from '@/lib/types';
import { Card, PageHeader } from '@/components/ui/Section';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Sheet } from '@/components/ui/Sheet';
import { Field, TextInput } from '@/components/ui/Field';
import { SyncStatus } from '@/components/layout/AppShell';

export function DeviceIcon({ d, className = 'size-5' }: { d: Pick<Device, 'form_factor' | 'platform'>; className?: string }) {
  if (d.form_factor === 'phone') return <Smartphone className={className} />;
  if (d.form_factor === 'tablet') return <Tablet className={className} />;
  return d.platform === 'windows' || d.platform === 'linux' ? <Monitor className={className} /> : <Laptop className={className} />;
}

export function Profile() {
  const room = useApp((s) => s.room);
  const { person, device, isAdmin } = useMe();
  const [editName, setEditName] = useState(false);
  const [editDevice, setEditDevice] = useState(false);

  if (!person || !device) return null;
  return (
    <div className="space-y-5">
      <PageHeader title="Profil" sub="Tanpa akun — identitasmu melekat pada perangkat ini" />

      <Card className="p-6">
        <div className="flex flex-col items-center text-center">
          <AvatarEditor />
          <div className="mt-4 flex items-center gap-1.5">
            <h2 className="text-[22px] font-extrabold tracking-tight">{person.name}</h2>
            <button onClick={() => setEditName(true)} aria-label="Ubah nama" className="rounded-full p-1.5 text-ink-3 hover:bg-surface-3 hover:text-ink"><Pencil className="size-4" /></button>
          </div>
          <p className="mt-0.5 flex items-center gap-1.5 text-[14px] text-ink-2"><DeviceIcon d={device} className="size-4" /> {device.device_name}</p>
        </div>
        <dl className="mt-6 divide-y divide-line border-t border-line">
          <div className="flex items-center justify-between py-3">
            <dt className="text-[14px] text-ink-2">Finance Room</dt>
            <dd className="text-right text-[14px] font-semibold">{room?.name}</dd>
          </div>
          <div className="flex items-center justify-between py-3">
            <dt className="text-[14px] text-ink-2">Nama perangkat</dt>
            <dd><button onClick={() => setEditDevice(true)} className="inline-flex items-center gap-1.5 text-[14px] font-semibold hover:underline">{device.device_name} <Pencil className="size-3.5 text-ink-3" /></button></dd>
          </div>
          <div className="flex items-center justify-between py-3">
            <dt className="text-[14px] text-ink-2">Platform</dt>
            <dd className="text-[14px] font-semibold">{PLATFORM_LABEL[device.platform]}</dd>
          </div>
          <div className="flex items-center justify-between py-3">
            <dt className="text-[14px] text-ink-2">Status perangkat</dt>
            <dd className="flex items-center gap-2 text-[14px] font-semibold">
              <span className="rounded-full bg-ok-soft px-2.5 py-0.5 text-[12.5px] font-bold text-pos">Aktif</span>
              <span className="rounded-full bg-surface-3 px-2.5 py-0.5 text-[12.5px] font-bold">{isAdmin ? 'Admin' : 'Anggota'}</span>
            </dd>
          </div>
          <div className="flex items-center justify-between py-3">
            <dt className="text-[14px] text-ink-2">Terhubung sejak</dt>
            <dd className="text-[14px] font-semibold">{fmtLongDate(device.joined_at)}</dd>
          </div>
          <div className="flex items-center justify-between py-3">
            <dt className="text-[14px] text-ink-2">Sinkronisasi</dt>
            <dd><SyncStatus /></dd>
          </div>
        </dl>
      </Card>

      <Card className="divide-y divide-line lg:hidden">
        {[
          { to: '/hari-ini', label: 'Hari ini', icon: CalendarDays },
          { to: '/statistik', label: 'Statistik', icon: BarChart3 },
          { to: '/aktivitas', label: 'Activity Log', icon: Activity },
          { to: '/pengaturan', label: 'Pengaturan', icon: Settings },
        ].map(({ to, label, icon: Icon }) => (
          <Link key={to} to={to} className="flex items-center gap-3 px-5 py-4 text-[15px] font-semibold">
            <Icon className="size-5 text-ink-2" />
            <span className="flex-1">{label}</span>
            <ChevronRight className="size-4 text-ink-3" />
          </Link>
        ))}
      </Card>

      <OtherPeople />

      <NameSheet open={editName} onClose={() => setEditName(false)} />
      <DeviceNameSheet open={editDevice} onClose={() => setEditDevice(false)} device={device} />
    </div>
  );
}

function OtherPeople() {
  const people = useApp((s) => s.people);
  const devices = useApp((s) => s.devices);
  const { person } = useMe();
  const others = people.filter((p) => p.id !== person?.id);
  if (!others.length) return null;
  return (
    <Card className="p-5">
      <h2 className="text-[16px] font-bold">Anggota lain</h2>
      <ul className="mt-3 space-y-3">
        {others.map((p) => {
          const devs = devices.filter((d) => d.person_id === p.id && !d.revoked_at);
          const last = devs.map((d) => d.last_seen_at).sort().pop();
          return (
            <li key={p.id} className="flex items-center gap-3">
              <Avatar person={p} size={38} />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{p.name}</span>
                <span className="block truncate text-[12.5px] text-ink-2">{devs.map((d) => d.device_name).join(', ') || 'Tidak ada perangkat aktif'}</span>
              </span>
              {last && <span className="text-[12px] text-ink-3">aktif {relativeTime(last)}</span>}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function AvatarEditor() {
  const { person } = useMe();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  if (!person) return null;
  const set = async (patch: Parameters<typeof updatePerson>[1]) => {
    try { await updatePerson(person.id, patch); } catch (e) { toast(errorMessage(e), 'error'); }
  };
  return (
    <>
      <button onClick={() => setOpen(true)} className="group relative" aria-label="Ubah foto atau avatar">
        <Avatar person={person} size={88} />
        <span className="absolute bottom-0 right-0 flex size-8 items-center justify-center rounded-full border-2 border-surface bg-ink text-paper"><Camera className="size-4" /></span>
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Foto atau avatar" labelledBy="avatar-title">
        <div className="space-y-5 pt-1">
          <input ref={fileRef} type="file" accept="image/*" className="sr-only" onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            setBusy(true);
            try {
              const path = await uploadImage(f, 'avatars');
              await updatePerson(person.id, { avatar_path: path });
              toast('Foto profil diperbarui', 'success');
              setOpen(false);
            } catch (err) { toast(errorMessage(err), 'error'); } finally { setBusy(false); }
          }} />
          <Button block variant="outline" loading={busy} onClick={() => fileRef.current?.click()} icon={<Camera className="size-4" />}>Unggah foto</Button>
          {person.avatar_path && <Button block variant="ghost" onClick={() => set({ avatar_path: null })}>Hapus foto</Button>}
          <Field label="Atau pilih emoji">
            <div className="grid grid-cols-6 gap-2">
              <button onClick={() => set({ avatar: null, avatar_path: null })} className={clsx('flex aspect-square items-center justify-center rounded-2xl border text-[15px] font-bold', !person.avatar ? 'border-ink' : 'border-line')}>{person.name.charAt(0).toUpperCase()}</button>
              {AVATAR_EMOJIS.map((e) => (
                <button key={e} onClick={() => set({ avatar: e, avatar_path: null })} className={clsx('flex aspect-square items-center justify-center rounded-2xl border text-[22px]', person.avatar === e ? 'border-ink' : 'border-line')}>{e}</button>
              ))}
            </div>
          </Field>
          <Field label="Warna">
            <div className="flex gap-2">
              {AVATAR_TONES.map((t, i) => (
                <button key={i} onClick={() => set({ color: i + 1 })} aria-label={`Warna ${i + 1}`}
                  className={clsx('size-10 rounded-full', person.color === i + 1 && 'ring-2 ring-ink ring-offset-2 ring-offset-surface')} style={{ background: t.bg }} />
              ))}
            </div>
          </Field>
        </div>
      </Sheet>
    </>
  );
}

function NameSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { person } = useMe();
  const [name, setName] = useState(person?.name ?? '');
  const [busy, setBusy] = useState(false);
  return (
    <Sheet open={open} onClose={onClose} title="Ubah nama" labelledBy="name-title"
      footer={<Button block size="lg" loading={busy} disabled={!name.trim()} onClick={async () => {
        setBusy(true);
        try { await updatePerson(person!.id, { name: name.trim() }); toast('Nama diperbarui', 'success'); onClose(); } catch (e) { toast(errorMessage(e), 'error'); } finally { setBusy(false); }
      }}>Simpan</Button>}>
      <Field label="Nama" htmlFor="pname" hint="Nama ini tampil di setiap transaksi yang kamu catat, di semua perangkatmu.">
        <TextInput id="pname" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} autoFocus />
      </Field>
    </Sheet>
  );
}

export function DeviceNameSheet({ open, onClose, device }: { open: boolean; onClose: () => void; device: Device | null }) {
  const [name, setName] = useState(device?.device_name ?? '');
  const [busy, setBusy] = useState(false);
  const [lastId, setLastId] = useState(device?.id);
  if (device?.id !== lastId) { setLastId(device?.id); setName(device?.device_name ?? ''); }
  return (
    <Sheet open={open} onClose={onClose} title="Ganti nama perangkat" labelledBy="dname-title"
      footer={<Button block size="lg" loading={busy} disabled={!name.trim()} onClick={async () => {
        if (!device) return;
        setBusy(true);
        try { await renameDevice(device.id, name.trim()); toast('Nama perangkat diperbarui', 'success'); onClose(); } catch (e) { toast(errorMessage(e), 'error'); } finally { setBusy(false); }
      }}>Simpan</Button>}>
      <Field label="Nama perangkat" htmlFor="dname" hint="Contoh: HP Ikhsan, Laptop Alya">
        <TextInput id="dname" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} autoFocus />
      </Field>
    </Sheet>
  );
}
