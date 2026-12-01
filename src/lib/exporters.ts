/** Ekspor transaksi ke CSV, Excel (.xlsx), dan PDF — dibuat di perangkat. */
import type { Category, Person, Transaction, Wallet } from './types';
import { NECESSITY_LABEL, TX_TYPE_LABEL, paymentLabel } from './constants';
import { fmt, type Period } from './dates';
import { totals } from './analytics';
import { formatNumber } from './money';

export interface ExportContext {
  roomName: string;
  categories: Category[];
  people: Person[];
  wallets?: Wallet[];
  period: Period | null;
  periodLabel: string;
}

export interface ExportRow {
  tanggal: string;
  jam: string;
  wallet: string;
  pengguna: string;
  jenis: string;
  kategori: string;
  subkategori: string;
  klasifikasi: string;
  nominal: number;
  metode: string;
  alasan: string;
  catatan: string;
}

export const EXPORT_HEADERS: { key: keyof ExportRow; label: string }[] = [
  { key: 'tanggal', label: 'Tanggal' },
  { key: 'jam', label: 'Jam' },
  { key: 'wallet', label: 'Wallet' },
  { key: 'pengguna', label: 'Pengguna' },
  { key: 'jenis', label: 'Jenis transaksi' },
  { key: 'kategori', label: 'Kategori' },
  { key: 'subkategori', label: 'Subkategori' },
  { key: 'klasifikasi', label: 'Kebutuhan/Keinginan' },
  { key: 'nominal', label: 'Nominal' },
  { key: 'metode', label: 'Metode pembayaran' },
  { key: 'alasan', label: 'Alasan' },
  { key: 'catatan', label: 'Catatan' },
];

export function toRows(txs: Transaction[], ctx: ExportContext): ExportRow[] {
  const cat = new Map(ctx.categories.map((c) => [c.id, c.name]));
  const person = new Map(ctx.people.map((p) => [p.id, p.name]));
  const wallet = new Map((ctx.wallets ?? []).map((w) => [w.id, w.name]));
  const wname = (id: string | null | undefined) => (id && wallet.get(id)) || '?';
  return [...txs]
    .filter((t) => !t.deleted_at)
    .sort((a, b) => a.occurred_at.localeCompare(b.occurred_at))
    .map((t) => ({
      tanggal: fmt(t.occurred_at, 'dd/MM/yyyy'),
      jam: fmt(t.occurred_at, 'HH:mm'),
      wallet: wname(t.wallet_id),
      pengguna: person.get(t.person_id) ?? '',
      jenis: TX_TYPE_LABEL[t.type],
      kategori: t.type === 'transfer' ? 'Transfer antar-wallet' : (t.category_id && cat.get(t.category_id)) || '',
      subkategori:
        t.type === 'transfer'
          ? `${wname(t.source_wallet_id ?? t.wallet_id)} ke ${wname(t.destination_wallet_id)}`
          : (t.subcategory_id && cat.get(t.subcategory_id)) || '',
      klasifikasi: t.necessity ? NECESSITY_LABEL[t.necessity] : '',
      nominal: t.amount,
      metode: t.payment_method ? paymentLabel(t.payment_method) : '',
      alasan: t.reason ?? '',
      catatan: t.note ?? '',
    }));
}

function fileBase(ctx: ExportContext) {
  const slug = ctx.roomName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'duit-kita';
  const range = ctx.period ? `${fmt(ctx.period.start, 'yyyyMMdd')}-${fmt(new Date(ctx.period.end.getTime() - 1), 'yyyyMMdd')}` : 'semua';
  return `duitkita_${slug}_${range}`;
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function exportCSV(txs: Transaction[], ctx: ExportContext) {
  const rows = toRows(txs, ctx);
  const esc = (v: string | number) => {
    const s = String(v);
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [EXPORT_HEADERS.map((h) => h.label).join(',')];
  for (const r of rows) lines.push(EXPORT_HEADERS.map((h) => esc(r[h.key])).join(','));
  // BOM agar Excel membaca UTF-8 dengan benar
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  downloadBlob(blob, `${fileBase(ctx)}.csv`);
}

export async function exportExcel(txs: Transaction[], ctx: ExportContext) {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const rows = toRows(txs, ctx);
  const header = EXPORT_HEADERS.map((h) => ({ value: h.label, fontWeight: 'bold' as const, backgroundColor: '#E1EDE6' }));
  const body = rows.map((r) =>
    EXPORT_HEADERS.map((h) =>
      h.key === 'nominal'
        ? { value: r.nominal, type: Number, format: '"Rp"#,##0' }
        : { value: String(r[h.key]), type: String },
    ),
  );
  const t = totals(txs);
  const summary = [
    [],
    [{ value: 'Total pendapatan', fontWeight: 'bold' as const }, ...Array(7).fill(null), { value: t.income, type: Number, format: '"Rp"#,##0', fontWeight: 'bold' as const }],
    [{ value: 'Total pengeluaran', fontWeight: 'bold' as const }, ...Array(7).fill(null), { value: t.expense, type: Number, format: '"Rp"#,##0', fontWeight: 'bold' as const }],
    [{ value: 'Sisa', fontWeight: 'bold' as const }, ...Array(7).fill(null), { value: t.net, type: Number, format: '"Rp"#,##0', fontWeight: 'bold' as const }],
  ];
  const blob = await writeXlsxFile([header, ...body, ...summary] as never, {
    sheet: 'Transaksi',
    columns: [{ width: 12 }, { width: 7 }, { width: 18 }, { width: 14 }, { width: 18 }, { width: 16 }, { width: 22 }, { width: 20 }, { width: 16 }, { width: 18 }, { width: 28 }, { width: 32 }],
    stickyRowsCount: 1,
  }).toBlob();
  downloadBlob(blob, `${fileBase(ctx)}.xlsx`);
}

export async function exportPDF(txs: Transaction[], ctx: ExportContext) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const rows = toRows(txs, ctx);
  const t = totals(txs);
  const rp = (n: number) => `${n < 0 ? '-' : ''}Rp${formatNumber(Math.abs(n))}`;
  const W = doc.internal.pageSize.getWidth();

  doc.setFillColor(15, 59, 48);
  doc.rect(0, 0, W, 64, 'F');
  doc.setTextColor(234, 242, 236);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('DUIT KITA', 36, 30);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(`${ctx.roomName}  |  Laporan transaksi ${ctx.periodLabel}`, 36, 48);
  doc.text(`Dibuat ${fmt(new Date(), 'd MMMM yyyy, HH.mm')}`, W - 36, 48, { align: 'right' });

  doc.setTextColor(20, 33, 28);
  const stats = [
    ['Pendapatan', rp(t.income)],
    ['Pengeluaran', rp(t.expense)],
    ['Sisa', rp(t.net)],
    ['Kebutuhan', rp(t.need)],
    ['Keinginan', rp(t.want)],
    ['Jumlah transaksi', String(t.count)],
  ];
  const colW = (W - 72) / stats.length;
  stats.forEach(([label, value], i) => {
    const x = 36 + i * colW;
    doc.setFontSize(8);
    doc.setTextColor(85, 97, 91);
    doc.text(label, x, 88);
    doc.setFontSize(12);
    doc.setTextColor(20, 33, 28);
    doc.setFont('helvetica', 'bold');
    doc.text(value, x, 104);
    doc.setFont('helvetica', 'normal');
  });

  autoTable(doc, {
    startY: 122,
    head: [EXPORT_HEADERS.map((h) => h.label)],
    body: rows.map((r) => EXPORT_HEADERS.map((h) => (h.key === 'nominal' ? rp(r.nominal) : String(r[h.key])))),
    styles: { font: 'helvetica', fontSize: 7.5, cellPadding: 4, textColor: [20, 33, 28], lineColor: [227, 230, 224], lineWidth: 0.5 },
    headStyles: { fillColor: [225, 237, 230], textColor: [15, 59, 48], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [247, 248, 245] },
    columnStyles: { 8: { halign: 'right', fontStyle: 'bold' } },
    margin: { left: 36, right: 36 },
    didDrawPage: () => {
      const h = doc.internal.pageSize.getHeight();
      doc.setFontSize(8);
      doc.setTextColor(135, 145, 139);
      doc.text(`Halaman ${doc.getNumberOfPages()}`, W - 36, h - 18, { align: 'right' });
    },
  });
  doc.save(`${fileBase(ctx)}.pdf`);
}
