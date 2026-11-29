import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { AVATAR_TONES } from '@/lib/constants';
import type { Person } from '@/lib/types';
import { signedImageUrl } from '@/store/app';

export function Avatar({ person, size = 36, className, ring }: {
  person: Pick<Person, 'name' | 'avatar' | 'color'> & { avatar_path?: string | null } | null | undefined;
  size?: number;
  className?: string;
  ring?: boolean;
}) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    if (person?.avatar_path) void signedImageUrl(person.avatar_path).then((u) => alive && setUrl(u));
    else setUrl(null);
    return () => { alive = false; };
  }, [person?.avatar_path]);
  const tone = AVATAR_TONES[((person?.color ?? 1) - 1) % AVATAR_TONES.length];
  const initial = (person?.name ?? '?').trim().charAt(0).toUpperCase();
  return (
    <span
      className={clsx('inline-flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full font-bold', ring && 'ring-2 ring-surface', className)}
      style={{ width: size, height: size, background: tone.bg, color: tone.fg, fontSize: size * (person?.avatar ? 0.5 : 0.42) }}
      aria-hidden
    >
      {url ? <img src={url} alt="" className="size-full object-cover" /> : person?.avatar || initial}
    </span>
  );
}

export function AvatarPair({ people, size = 30 }: { people: Parameters<typeof Avatar>[0]['person'][]; size?: number }) {
  return (
    <span className="flex -space-x-2">
      {people.slice(0, 3).map((p, i) => <Avatar key={i} person={p} size={size} ring />)}
    </span>
  );
}
