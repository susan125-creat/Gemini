// Tes integrasi backend DUIT KITA terhadap Supabase sungguhan (lokal atau cloud).
//
//   SUPABASE_URL=http://localhost:54321 SUPABASE_ANON_KEY=... npm run test:integration
//
// Mensimulasikan beberapa perangkat (sesi anonim terpisah) untuk menguji:
// pembuatan & gabung ruang, RLS antar-ruang, validasi transaksi, audit log,
// realtime, pencabutan perangkat, rotasi kode, rate limit, tagihan rutin,
// restore backup, dan kebijakan Storage.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const URL = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_ANON_KEY;
if (!URL || !KEY) {
  console.log('Lewati: set SUPABASE_URL dan SUPABASE_ANON_KEY untuk menjalankan tes integrasi.');
  process.exit(0);
}

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
}

async function device() {
  const sb = createClient(URL, KEY, {
    auth: { storage: memoryStorage(), persistSession: true, autoRefreshToken: false },
  });
  const { data, error } = await sb.auth.signInAnonymously();
  if (error) throw error;
  return { sb, uid: data.user.id };
}

const rpc = async (d, fn, args) => {
  const { data, error } = await d.sb.rpc(fn, args);
  if (error) throw Object.assign(new Error(error.message), { code: error.code, hint: error.hint });
  return data;
};

let A, B, C, room, code, people, cats;

before(async () => {
  [A, B, C] = await Promise.all([device(), device(), device()]);
});

after(async () => {
  for (const d of [A, B, C]) await d?.sb.removeAllChannels();
});

const expenseCat = () => cats.find((c) => c.kind === 'expense' && !c.parent_id && c.name === 'Makanan');
const sub = (parent, name) => cats.find((c) => c.parent_id === parent.id && c.name === name);

function expense(extra = {}) {
  const makanan = expenseCat();
  return {
    id: randomUUID(), room_id: room, type: 'expense', amount: 35000,
    category_id: makanan.id, subcategory_id: sub(makanan, 'Jajan').id, necessity: 'want',
    payment_method: 'qris', occurred_at: new Date().toISOString(), person_id: people.ikhsan, ...extra,
  };
}

test('perangkat A membuat ruang dan mendapat kode acak', async () => {
  const res = await rpc(A, 'create_room', {
    p_room_name: 'Keuangan Ikhsan & Alya', p_person_name: 'Ikhsan', p_device_name: 'HP Ikhsan',
    p_platform: 'android', p_form_factor: 'phone', p_user_agent: 'test',
  });
  room = res.room_id;
  code = res.access_code;
  assert.match(code, /^DK-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.match(room, /^[0-9a-f-]{36}$/);
  people = { ikhsan: res.person_id };
  const { data } = await A.sb.from('categories').select('*').eq('room_id', room);
  cats = data;
  assert.equal(cats.filter((c) => c.kind === 'expense' && !c.parent_id).length, 5);
  assert.equal(cats.filter((c) => c.kind === 'income').length, 7);
});

test('kode salah ditolak, kode benar menampilkan pratinjau ruang', async () => {
  const wrong = await rpc(B, 'preview_room', { p_code: 'DK-AAAA-BBBB-CCCC' });
  assert.equal(wrong.error, 'INVALID_CODE');
  const ok = await rpc(B, 'preview_room', { p_code: code.toLowerCase().replaceAll('-', ' ') });
  assert.equal(ok.room_name, 'Keuangan Ikhsan & Alya');
  assert.deepEqual(ok.people.map((p) => p.name), ['Ikhsan']);
});

test('perangkat B bergabung sebagai Alya', async () => {
  const res = await rpc(B, 'join_room', {
    p_code: code, p_person_id: null, p_person_name: 'Alya', p_device_name: 'Laptop Alya',
    p_platform: 'windows', p_form_factor: 'desktop', p_user_agent: 'test',
  });
  assert.equal(res.room_id, room);
  people.alya = res.person_id;
  const again = await rpc(B, 'join_room', {
    p_code: code, p_person_id: null, p_person_name: 'Alya', p_device_name: 'Laptop Alya',
  });
  assert.equal(again.already_member, true);
  const { data: devs } = await A.sb.from('devices').select('*').eq('room_id', room);
  assert.equal(devs.length, 2);
});

test('perangkat luar (C) tidak bisa membaca atau menulis ke ruang', async () => {
  for (const t of ['rooms', 'room_secrets', 'people', 'devices', 'categories', 'transactions', 'activity_log']) {
    const { data, error } = await C.sb.from(t).select('*');
    assert.equal(error, null);
    assert.equal(data.length, 0, `C melihat ${t}`);
  }
  const { error } = await C.sb.from('transactions').insert(expense());
  assert.ok(error, 'insert oleh non-member harus gagal');
});

test('realtime: transaksi dari A muncul di B tanpa refresh', async () => {
  const received = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout realtime')), 15000);
    const ch = B.sb.channel(`room-${room}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'transactions', filter: `room_id=eq.${room}` },
        (payload) => { clearTimeout(timer); resolve(payload.new); })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await new Promise((r) => setTimeout(r, 500));
          const { error } = await A.sb.from('transactions').insert(expense({ amount: 25000, note: 'Gojek realtime' }));
          if (error) reject(error);
        }
      });
    void ch;
  });
  const row = await received;
  assert.equal(row.amount, 25000);
  assert.equal(row.note, 'Gojek realtime');
});

test('identitas pencatat tidak bisa dipalsukan', async () => {
  const tx = expense({ person_id: people.alya, created_by: B.uid });
  const { error } = await A.sb.from('transactions').insert(tx);
  assert.equal(error, null);
  const { data } = await A.sb.from('transactions').select('*').eq('id', tx.id).single();
  assert.equal(data.person_id, people.ikhsan);
  assert.equal(data.created_by, A.uid);
});

test('validasi: kebutuhan/keinginan wajib, nominal positif, subkategori cocok', async () => {
  let r = await A.sb.from('transactions').insert(expense({ necessity: null }));
  assert.ok(r.error);
  r = await A.sb.from('transactions').insert(expense({ amount: -5 }));
  assert.ok(r.error);
  const transport = cats.find((c) => c.name === 'Transportasi');
  r = await A.sb.from('transactions').insert(expense({ subcategory_id: sub(transport, 'Gojek').id }));
  assert.ok(r.error, 'subkategori dari kategori lain harus ditolak');
  r = await A.sb.from('transactions').insert(expense({ amount: 10.5 }));
  assert.ok(r.error, 'nominal pecahan harus ditolak');
});

test('edit & hapus tercatat di activity log, hapus permanen tidak diizinkan', async () => {
  const tx = expense({ amount: 25000 });
  await A.sb.from('transactions').insert(tx);
  const up = await B.sb.from('transactions').update({ amount: 35000 }).eq('id', tx.id);
  assert.equal(up.error, null);
  const del = await B.sb.from('transactions').delete().eq('id', tx.id);
  assert.ok(del.error, 'DELETE harus ditolak');
  const soft = await B.sb.from('transactions').update({ deleted_at: new Date().toISOString() }).eq('id', tx.id);
  assert.equal(soft.error, null);
  const { data: log } = await A.sb.from('activity_log').select('*').eq('entity_id', tx.id).order('id');
  assert.deepEqual(log.map((l) => l.action), ['transaction.created', 'transaction.updated', 'transaction.deleted']);
  assert.deepEqual(log[1].meta.changed.amount, [25000, 35000]);
  assert.equal(log[1].actor_name, 'Alya');
  const ins = await B.sb.from('activity_log').insert({ room_id: room, action: 'fake' });
  assert.ok(ins.error, 'klien tidak boleh menulis log');
});

test('transfer internal: kategori dikosongkan, orang wajib berbeda', async () => {
  const id = randomUUID();
  const { error } = await A.sb.from('transactions').insert({
    id, room_id: room, type: 'transfer', amount: 100000, occurred_at: new Date().toISOString(),
    person_id: people.ikhsan, from_person_id: people.ikhsan, to_person_id: people.alya, category_id: expenseCat().id,
  });
  assert.equal(error, null);
  const { data } = await A.sb.from('transactions').select('*').eq('id', id).single();
  assert.equal(data.category_id, null);
  const bad = await A.sb.from('transactions').insert({
    id: randomUUID(), room_id: room, type: 'transfer', amount: 1, occurred_at: new Date().toISOString(),
    person_id: people.ikhsan, from_person_id: people.ikhsan, to_person_id: people.ikhsan,
  });
  assert.ok(bad.error);
});

test('insert idempoten (sinkronisasi offline) tidak menggandakan transaksi', async () => {
  const tx = expense({ amount: 12000 });
  for (let i = 0; i < 3; i++) {
    const { error } = await A.sb.from('transactions').upsert(tx, { onConflict: 'id', ignoreDuplicates: true });
    assert.equal(error, null);
  }
  const { count } = await A.sb.from('transactions').select('*', { count: 'exact', head: true }).eq('id', tx.id);
  assert.equal(count, 1);
});

test('tagihan rutin otomatis dicatat sekali per jatuh tempo', async () => {
  const kebutuhan = cats.find((c) => c.name === 'Kebutuhan' && !c.parent_id);
  const d = new Date();
  d.setMonth(d.getMonth() - 2);
  const start = d.toISOString().slice(0, 10);
  const { data: rec, error } = await A.sb.from('recurring').insert({
    room_id: room, name: 'Internet', type: 'expense', amount: 350000, category_id: kebutuhan.id,
    subcategory_id: sub(kebutuhan, 'Internet').id, necessity: 'need', payment_method: 'bank',
    frequency: 'monthly', start_date: start, next_due: start, auto_post: true,
  }).select().single();
  assert.equal(error, null);
  const n1 = await rpc(B, 'process_due_recurring', { p_room: room });
  assert.equal(n1, 3);
  const n2 = await rpc(A, 'process_due_recurring', { p_room: room });
  assert.equal(n2, 0);
  const { count } = await A.sb.from('transactions').select('*', { count: 'exact', head: true }).eq('recurring_id', rec.id);
  assert.equal(count, 3);
});

test('hanya admin yang bisa rotasi kode; kode lama tidak berlaku', async () => {
  await assert.rejects(rpc(B, 'rotate_access_code', { p_room: room }));
  const fresh = await rpc(A, 'rotate_access_code', { p_room: room });
  assert.notEqual(fresh, code);
  const old = await rpc(C, 'preview_room', { p_code: code });
  assert.equal(old.error, 'INVALID_CODE');
  code = fresh;
});

test('backup → restore idempoten dan bisa ke ruang baru', async () => {
  const pick = async (t) => (await A.sb.from(t).select('*').eq('room_id', room)).data;
  const payload = {
    app: 'duitkita', version: 1, exported_at: new Date().toISOString(),
    people: await pick('people'), categories: await pick('categories'),
    transactions: await pick('transactions'), budgets: await pick('budgets'), recurring: await pick('recurring'),
  };
  const same = await rpc(A, 'restore_backup', { p_room: room, p_payload: payload });
  assert.equal(same.transactions, 0);
  assert.equal(same.skipped, payload.transactions.length);

  const D = await device();
  const nr = await rpc(D, 'create_room', { p_room_name: 'Ruang Baru', p_person_name: 'Ikhsan', p_device_name: 'PC' });
  const r1 = await rpc(D, 'restore_backup', { p_room: nr.room_id, p_payload: payload });
  assert.equal(r1.transactions, payload.transactions.length);
  const r2 = await rpc(D, 'restore_backup', { p_room: nr.room_id, p_payload: payload });
  assert.equal(r2.transactions, 0, 'restore kedua tidak boleh menggandakan');
  const { count } = await D.sb.from('transactions').select('*', { count: 'exact', head: true }).eq('room_id', nr.room_id);
  assert.equal(count, payload.transactions.filter((t) => !t.deleted_at).length + payload.transactions.filter((t) => t.deleted_at).length);
  await assert.rejects(rpc(B, 'restore_backup', { p_room: room, p_payload: payload }), 'member biasa tidak boleh restore');
});

test('storage struk hanya untuk anggota ruang', async () => {
  const blob = new Blob([new Uint8Array([255, 216, 255, 224])], { type: 'image/jpeg' });
  const path = `${room}/${randomUUID()}.jpg`;
  const up = await A.sb.storage.from('receipts').upload(path, blob, { contentType: 'image/jpeg' });
  assert.equal(up.error, null);
  const read = await B.sb.storage.from('receipts').createSignedUrl(path, 60);
  assert.equal(read.error, null);
  const intruder = await C.sb.storage.from('receipts').createSignedUrl(path, 60);
  assert.ok(intruder.error, 'non-member tidak boleh membaca struk');
  const intruderUp = await C.sb.storage.from('receipts').upload(`${room}/${randomUUID()}.jpg`, blob, { contentType: 'image/jpeg' });
  assert.ok(intruderUp.error, 'non-member tidak boleh upload');
});

test('perangkat yang dicabut kehilangan akses dan tidak bisa bergabung lagi', async () => {
  const { data: devs } = await A.sb.from('devices').select('*').eq('room_id', room);
  const bRow = devs.find((d) => d.device_id === B.uid);
  await assert.rejects(rpc(B, 'revoke_device', { p_room: room, p_device_row: devs.find((d) => d.device_id === A.uid).id }));
  await rpc(A, 'revoke_device', { p_room: room, p_device_row: bRow.id });
  const { data: tx } = await B.sb.from('transactions').select('*');
  assert.equal(tx.length, 0);
  const { data: own } = await B.sb.from('devices').select('*').eq('id', bRow.id).single();
  assert.ok(own.revoked_at, 'perangkat tetap bisa melihat status pencabutannya');
  await assert.rejects(rpc(B, 'join_room', { p_code: code, p_person_id: null, p_person_name: 'Alya', p_device_name: 'x' }), /DEVICE_REVOKED/);
});

test('rate limit menebak kode (maks 8 gagal / 15 menit)', async () => {
  const E = await device();
  for (let i = 0; i < 8; i++) {
    const res = await rpc(E, 'preview_room', { p_code: `DK-AAAA-AAAA-AAA${'ABCDEFGH'[i]}` });
    assert.equal(res.error, 'INVALID_CODE');
  }
  // percobaan ke-9 diblokir, bahkan dengan kode yang benar
  await assert.rejects(rpc(E, 'preview_room', { p_code: code }), /RATE_LIMITED/);
});
