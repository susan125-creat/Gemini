import { useMemo, useState } from 'react';
import { loadMoreActivity, openDetail, toast, useApp } from '@/store/app';
import { useLookups } from '@/hooks/useRoom';
import { changeLines, describeActivity } from '@/lib/activityText';
import { dayHeading, fmtTime, toDateInput } from '@/lib/dates';
import { errorMessage } from '@/lib/errors';
import { Card, PageHeader } from '@/components/ui/Section';
import { Chip } from '@/components/ui/Chip';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import type { Activity as Act } from '@/lib/types';

const FILTERS = [
  { value: 'all', label: 'Semua' },
  { value: 'transaction', label: 'Transaksi' },
  { value: 'budget', label: 'Budget & tagihan' },
  { value: 'device', label: 'Perangkat' },
  { value: 'room', label: 'Ruang' },
] as const;

export function ActivityLog() {
  const activity = useApp((s) => s.activity);
  const done = useApp((s) => s.activityDone);
  const transactions = useApp((s) => s.transactions);
  const l = useLookups();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['value']>('all');
  const [busy, setBusy] = useState(false);

  const groups = useMemo(() => {
    const map = new Map<string, { a: Act; d: ReturnType<typeof describeActivity> }[]>();
    for (const a of activity) {
      const d = describeActivity(a, l);
      if (filter !== 'all' && d.group !== filter) continue;
      const k = toDateInput(new Date(a.created_at));
      const arr = map.get(k) ?? [];
      arr.push({ a, d });
      map.set(k, arr);
    }
    return [...map.entries()];
  }, [activity, l, filter]);

  const txIds = useMemo(() => new Set(transactions.map((t) => t.id)), [transactions]);

  return (
    <div>
      <PageHeader title="Activity Log" sub="Semua perubahan tercatat permanen dan tidak bisa dihapus dari aplikasi" />
      <div className="no-scrollbar -mx-4 mb-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        {FILTERS.map((f) => <Chip key={f.value} active={filter === f.value} onClick={() => setFilter(f.value)}>{f.label}</Chip>)}
      </div>
      <Card className="p-4 sm:p-6">
        {groups.length === 0 ? (
          <EmptyState title="Belum ada aktivitas" />
        ) : (
          <div className="space-y-6">
            {groups.map(([day, items]) => (
              <section key={day}>
                <h2 className="mb-2 text-[13px] font-bold text-ink-2">{dayHeading(items[0].a.created_at)}</h2>
                <ol className="space-y-1">
                  {items.map(({ a, d }) => {
                    const lines = a.action === 'transaction.updated' ? changeLines(a, l) : [];
                    const clickable = a.entity === 'transaction' && a.entity_id && txIds.has(a.entity_id);
                    const Inner = (
                      <>
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface-3 text-[16px]" aria-hidden>{d.icon}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[14.5px] leading-snug">{d.text}</span>
                          {lines.length > 0 && (
                            <span className="mt-1 block space-y-0.5 text-[12.5px] text-ink-2">
                              {lines.map((x) => <span key={x.field} className="block">{x.label}: {x.from} → <b className="text-ink">{x.to}</b></span>)}
                            </span>
                          )}
                        </span>
                        <span className="shrink-0 tnum text-[12.5px] text-ink-3">{fmtTime(a.created_at)}</span>
                      </>
                    );
                    return (
                      <li key={a.id}>
                        {clickable ? (
                          <button onClick={() => openDetail(a.entity_id!)} className="flex w-full items-start gap-3 rounded-2xl p-2 text-left hover:bg-surface-2">{Inner}</button>
                        ) : (
                          <div className="flex items-start gap-3 p-2">{Inner}</div>
                        )}
                      </li>
                    );
                  })}
                </ol>
              </section>
            ))}
          </div>
        )}
        {!done && activity.length > 0 && (
          <div className="mt-6 text-center">
            <Button variant="secondary" loading={busy} onClick={async () => {
              setBusy(true);
              try { await loadMoreActivity(); } catch (e) { toast(errorMessage(e), 'error'); } finally { setBusy(false); }
            }}>Muat aktivitas lebih lama</Button>
          </div>
        )}
      </Card>
    </div>
  );
}
