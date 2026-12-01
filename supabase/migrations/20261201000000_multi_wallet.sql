-- =============================================================================
-- DUIT KITA — Multi-wallet & permission per wallet
--
--   * Setiap uang berada di sebuah wallet (dompet). Jumlah wallet dinamis.
--   * Hak akses berbasis wallet (bukan global), disimpan di wallet_access:
--       owner  : pemilik wallet pribadi — lihat, tambah, ubah, hapus, budget, pengaturan
--       shared : anggota wallet bersama — lihat, tambah, transfer, budget,
--                ubah/hapus transaksi yang ia catat sendiri
--       viewer : hanya melihat (VIEW ONLY)
--       (tanpa baris = wallet disembunyikan dari orang tersebut)
--   * Semua aturan ditegakkan di database (RLS + trigger), bukan hanya di UI.
--   * Transfer = satu baris transaksi dengan satu transfer_id, sumber
--     (source_wallet_id) dan tujuan (destination_wallet_id). Sisi OUT dan IN
--     diturunkan dari baris yang sama sehingga tidak mungkin tercatat sebelah
--     dan tidak pernah dihitung sebagai pendapatan/pengeluaran.
--   * Data lama tidak dihapus: transaksi lama dipindahkan ke wallet pribadi
--     orang yang mencatatnya; transfer lama antar-orang menjadi transfer antar
--     wallet pribadi. Saldo per orang tetap sama.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Tabel
-- -----------------------------------------------------------------------------

create table public.wallets (
  id               uuid primary key default gen_random_uuid(),
  room_id          uuid not null references public.rooms(id) on delete cascade,
  name             text not null check (char_length(btrim(name)) between 1 and 40),
  icon             text check (char_length(icon) <= 16),
  color            smallint not null default 1 check (color between 1 and 6),
  kind             text not null check (kind in ('personal', 'shared')),
  owner_person_id  uuid,
  description      text check (char_length(description) <= 200),
  active           boolean not null default true,
  sort_order       integer not null default 0,
  created_by       uuid default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (room_id, id),
  foreign key (room_id, owner_person_id) references public.people(room_id, id),
  constraint wallet_owner_matches_kind check ((kind = 'personal') = (owner_person_id is not null))
);
create index wallets_room_idx on public.wallets (room_id, sort_order, created_at);

create table public.wallet_access (
  wallet_id   uuid not null,
  room_id     uuid not null,
  person_id   uuid not null,
  role        text not null check (role in ('owner', 'shared', 'viewer')),
  created_at  timestamptz not null default now(),
  primary key (wallet_id, person_id),
  foreign key (room_id, wallet_id) references public.wallets(room_id, id) on delete cascade,
  foreign key (room_id, person_id) references public.people(room_id, id) on delete cascade
);
create index wallet_access_person_idx on public.wallet_access (person_id);

alter table public.transactions
  add column wallet_id             uuid,
  add column source_wallet_id      uuid,
  add column destination_wallet_id uuid,
  add column transfer_id           uuid,
  add constraint transactions_wallet_fk      foreign key (room_id, wallet_id)             references public.wallets(room_id, id),
  add constraint transactions_source_fk      foreign key (room_id, source_wallet_id)      references public.wallets(room_id, id),
  add constraint transactions_destination_fk foreign key (room_id, destination_wallet_id) references public.wallets(room_id, id);
create index transactions_wallet_idx on public.transactions (wallet_id) where deleted_at is null;
create index transactions_destination_idx on public.transactions (destination_wallet_id) where destination_wallet_id is not null;

alter table public.budgets
  add column wallet_id uuid,
  add constraint budgets_wallet_fk foreign key (room_id, wallet_id) references public.wallets(room_id, id) on delete cascade;

alter table public.recurring
  add column wallet_id uuid,
  add constraint recurring_wallet_fk foreign key (room_id, wallet_id) references public.wallets(room_id, id);

-- -----------------------------------------------------------------------------
-- Fungsi bantu (private)
-- -----------------------------------------------------------------------------

-- Peran orang yang sedang memanggil (perangkat ini) pada sebuah wallet. null = tidak punya akses.
create or replace function private.wallet_role(p_wallet uuid)
returns text language sql stable security definer set search_path = '' as $$
  select a.role
  from public.wallet_access a
  join public.devices d on d.room_id = a.room_id and d.person_id = a.person_id
  where a.wallet_id = p_wallet and d.device_id = auth.uid() and d.revoked_at is null
  limit 1;
$$;

create or replace function private.can_read_wallet(p_wallet uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_wallet is not null and private.wallet_role(p_wallet) is not null;
$$;

create or replace function private.can_write_wallet(p_wallet uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_wallet is not null and coalesce(private.wallet_role(p_wallet) in ('owner', 'shared'), false);
$$;

-- Boleh mengubah/menghapus transaksi di wallet ini? Owner: semua. Shared: hanya catatan sendiri.
create or replace function private.can_modify_tx(p_wallet uuid, p_person uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select case private.wallet_role(p_wallet)
    when 'owner' then true
    when 'shared' then coalesce(p_person = (
        select d.person_id from public.devices d join public.wallets w on w.room_id = d.room_id
        where w.id = p_wallet and d.device_id = auth.uid() and d.revoked_at is null limit 1), false)
    else false end;
$$;

-- Boleh mengubah pengaturan wallet (nama, ikon, warna, status)?
create or replace function private.can_manage_wallet(p_wallet uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.wallet_role(p_wallet) in ('owner', 'shared'), false);
$$;

-- Wallet pribadi utama seseorang (yang paling awal dibuat & masih aktif).
create or replace function private.person_wallet(p_room uuid, p_person uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select w.id from public.wallets w
  where w.room_id = p_room and w.kind = 'personal' and w.owner_person_id = p_person
  order by w.active desc, w.sort_order, w.created_at
  limit 1;
$$;

-- Wallet cadangan bila seseorang belum punya wallet pribadi.
create or replace function private.fallback_wallet(p_room uuid, p_person uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select coalesce(
    private.person_wallet(p_room, p_person),
    (select w.id from public.wallets w where w.room_id = p_room and w.kind = 'shared' order by w.active desc, w.created_at limit 1)
  );
$$;

-- -----------------------------------------------------------------------------
-- Trigger: wallet & hak akses
-- -----------------------------------------------------------------------------

create or replace function private.wallets_before_write()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.name := btrim(new.name);
  new.description := nullif(btrim(new.description), '');
  if tg_op = 'INSERT' then
    if current_user in ('authenticated', 'anon') then
      new.created_by := auth.uid();
      new.created_at := now();
    end if;
  else
    -- jenis & pemilik tidak bisa diubah setelah dibuat
    new.id := old.id;
    new.room_id := old.room_id;
    new.kind := old.kind;
    new.owner_person_id := old.owner_person_id;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger wallets_before_write
  before insert or update on public.wallets
  for each row execute function private.wallets_before_write();

-- Wallet baru: pribadi → owner untuk pemilik + viewer untuk orang lain; bersama → shared untuk semua.
create or replace function private.wallets_after_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'personal' then
    insert into public.wallet_access (wallet_id, room_id, person_id, role)
    select new.id, new.room_id, p.id, case when p.id = new.owner_person_id then 'owner' else 'viewer' end
    from public.people p where p.room_id = new.room_id
    on conflict do nothing;
  else
    insert into public.wallet_access (wallet_id, room_id, person_id, role)
    select new.id, new.room_id, p.id, 'shared'
    from public.people p where p.room_id = new.room_id
    on conflict do nothing;
  end if;
  return null;
end;
$$;

create trigger wallets_after_insert
  after insert on public.wallets
  for each row execute function private.wallets_after_insert();

-- Orang baru di ruang: dapat akses ke wallet yang ada + wallet pribadi "Uang <nama>".
create or replace function private.people_after_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.wallet_access (wallet_id, room_id, person_id, role)
  select w.id, w.room_id, new.id, case when w.kind = 'shared' then 'shared' else 'viewer' end
  from public.wallets w where w.room_id = new.room_id
  on conflict do nothing;

  insert into public.wallets (room_id, name, icon, color, kind, owner_person_id, sort_order)
  values (new.room_id, left('Uang ' || btrim(new.name), 40), '💰', new.color, 'personal', new.id,
          (select count(*) from public.wallets w where w.room_id = new.room_id));
  return null;
end;
$$;

create trigger people_after_insert
  after insert on public.people
  for each row execute function private.people_after_insert();

create trigger wallets_audit after insert or update on public.wallets
  for each row execute function private.generic_audit('wallet');

-- -----------------------------------------------------------------------------
-- Trigger transaksi: wallet wajib, transfer antar-wallet, permission
-- -----------------------------------------------------------------------------

create or replace function private.transactions_before_write()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_person uuid;
  v_client boolean := current_user in ('authenticated', 'anon');
begin
  if v_client then
    v_person := private.my_person(new.room_id);
    if v_person is null then
      raise exception 'NOT_A_MEMBER' using errcode = '42501';
    end if;
    if tg_op = 'INSERT' then
      new.person_id := v_person;
      new.created_by := auth.uid();
      new.created_at := now();
      new.updated_at := now();
      new.version := 1;
      new.deleted_at := null;
      new.deleted_by := null;
      new.recurring_id := null;
      new.recurring_due := null;
    else
      -- kolom identitas tidak boleh diubah
      new.id := old.id;
      new.room_id := old.room_id;
      new.person_id := old.person_id;
      new.created_by := old.created_by;
      new.created_at := old.created_at;
      new.recurring_id := old.recurring_id;
      new.recurring_due := old.recurring_due;
      new.transfer_id := old.transfer_id;
    end if;
  end if;

  if tg_op = 'UPDATE' then
    new.updated_at := now();
    new.updated_by := auth.uid();
    new.version := old.version + 1;
    if old.deleted_at is null and new.deleted_at is not null then
      new.deleted_at := now();
      new.deleted_by := auth.uid();
    elsif new.deleted_at is null then
      new.deleted_by := null;
    end if;
  end if;

  -- normalisasi teks
  new.reason := nullif(btrim(new.reason), '');
  new.note := nullif(btrim(new.note), '');

  if new.type = 'transfer' then
    -- Kompatibilitas: transfer gaya lama (antar-orang) → antar wallet pribadi
    if new.source_wallet_id is null and new.wallet_id is null and new.from_person_id is not null then
      new.source_wallet_id := private.person_wallet(new.room_id, new.from_person_id);
    end if;
    if new.destination_wallet_id is null and new.to_person_id is not null then
      new.destination_wallet_id := private.person_wallet(new.room_id, new.to_person_id);
    end if;
    new.source_wallet_id := coalesce(new.source_wallet_id, new.wallet_id);
    new.wallet_id := new.source_wallet_id;
    new.transfer_id := coalesce(new.transfer_id, new.id);
    new.category_id := null;
    new.subcategory_id := null;
    new.necessity := null;
    new.payment_method := coalesce(new.payment_method, 'other');
  else
    new.from_person_id := null;
    new.to_person_id := null;
    new.source_wallet_id := null;
    new.destination_wallet_id := null;
    new.transfer_id := null;
    if new.wallet_id is null then
      new.wallet_id := private.fallback_wallet(new.room_id, new.person_id);
    end if;
  end if;

  if new.wallet_id is null then
    raise exception 'WALLET_REQUIRED' using errcode = '23502', hint = 'Pilih wallet untuk transaksi ini.';
  end if;

  -- Permission per wallet (hanya untuk perubahan langsung dari perangkat)
  if v_client then
    if tg_op = 'UPDATE' then
      if not private.can_modify_tx(old.wallet_id, old.person_id) then
        raise exception 'WALLET_FORBIDDEN' using errcode = '42501',
          hint = 'Kamu hanya bisa melihat wallet ini (VIEW ONLY).';
      end if;
    end if;
    if not private.can_write_wallet(new.wallet_id) then
      raise exception 'WALLET_FORBIDDEN' using errcode = '42501',
        hint = 'Kamu tidak punya izin menambah transaksi di wallet ini.';
    end if;
    if new.type = 'transfer' and not private.can_read_wallet(new.destination_wallet_id) then
      raise exception 'WALLET_FORBIDDEN' using errcode = '42501', hint = 'Wallet tujuan tidak tersedia.';
    end if;
    if (tg_op = 'INSERT' or new.wallet_id is distinct from old.wallet_id
        or new.destination_wallet_id is distinct from old.destination_wallet_id)
       and exists (select 1 from public.wallets w
                   where w.id in (new.wallet_id, new.destination_wallet_id) and not w.active) then
      raise exception 'WALLET_INACTIVE' using errcode = 'P0001', hint = 'Wallet ini sedang nonaktif.';
    end if;
  end if;
  return new;
end;
$$;

-- Constraint transfer lama (antar-orang) dilepas dulu; constraint baru dipasang setelah migrasi data.
alter table public.transactions drop constraint tx_transfer_fields;

create or replace function private.tx_snapshot(t public.transactions)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'type', t.type, 'amount', t.amount, 'category_id', t.category_id, 'subcategory_id', t.subcategory_id,
    'necessity', t.necessity, 'reason', t.reason, 'note', t.note, 'payment_method', t.payment_method,
    'occurred_at', t.occurred_at, 'person_id', t.person_id, 'from_person_id', t.from_person_id,
    'to_person_id', t.to_person_id, 'receipt_path', t.receipt_path,
    'wallet_id', t.wallet_id, 'destination_wallet_id', t.destination_wallet_id
  );
$$;

-- Budget & tagihan rutin: wallet wajib (default wallet pribadi pembuat)
create or replace function private.wallet_scoped_before_write()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.wallet_id is null then
    new.wallet_id := private.fallback_wallet(new.room_id, private.my_person(new.room_id));
  end if;
  if new.wallet_id is null then
    raise exception 'WALLET_REQUIRED' using errcode = '23502', hint = 'Pilih wallet.';
  end if;
  if tg_op = 'UPDATE' then
    new.room_id := old.room_id;
  end if;
  return new;
end;
$$;

create trigger budgets_wallet_default before insert or update on public.budgets
  for each row execute function private.wallet_scoped_before_write();
create trigger recurring_wallet_default before insert or update on public.recurring
  for each row execute function private.wallet_scoped_before_write();

-- -----------------------------------------------------------------------------
-- Migrasi data lama
-- -----------------------------------------------------------------------------

set local duitkita.suppress_audit = 'on';

-- Wallet pribadi untuk setiap orang yang sudah ada (+ akses otomatis lewat trigger)
insert into public.wallets (room_id, name, icon, color, kind, owner_person_id, sort_order, created_at)
select p.room_id, left('Uang ' || btrim(p.name), 40), '💰', p.color, 'personal', p.id,
       row_number() over (partition by p.room_id order by p.created_at) - 1, p.created_at
from public.people p;

-- Wallet bersama untuk setiap ruang
insert into public.wallets (room_id, name, icon, color, kind, description, sort_order, created_at)
select r.id, 'Tabungan Kita', '🏦', 3, 'shared', 'Tabungan bersama', 100, r.created_at
from public.rooms r;

-- Transaksi lama → wallet pribadi pencatat; transfer lama → antar wallet pribadi
alter table public.transactions disable trigger transactions_audit;
alter table public.transactions disable trigger transactions_before_write;
alter table public.transactions disable trigger transactions_validate_category;

update public.transactions t
   set wallet_id = private.person_wallet(t.room_id, t.person_id)
 where t.type in ('income', 'expense');

update public.transactions t
   set source_wallet_id = private.person_wallet(t.room_id, t.from_person_id),
       destination_wallet_id = private.person_wallet(t.room_id, t.to_person_id),
       wallet_id = private.person_wallet(t.room_id, t.from_person_id),
       transfer_id = t.id
 where t.type = 'transfer';

alter table public.transactions enable trigger transactions_audit;
alter table public.transactions enable trigger transactions_before_write;
alter table public.transactions enable trigger transactions_validate_category;

update public.budgets b set wallet_id = private.fallback_wallet(b.room_id, null)
 where b.wallet_id is null;
update public.budgets b
   set wallet_id = coalesce(
     (select private.person_wallet(b.room_id, d.person_id) from public.devices d where d.device_id = b.created_by and d.room_id = b.room_id limit 1),
     b.wallet_id)
 where b.created_by is not null;

update public.recurring r
   set wallet_id = coalesce(
     (select private.person_wallet(r.room_id, d.person_id) from public.devices d where d.device_id = r.created_by and d.room_id = r.room_id limit 1),
     private.fallback_wallet(r.room_id, null))
 where r.wallet_id is null;

set local duitkita.suppress_audit = 'off';

alter table public.transactions alter column wallet_id set not null;
alter table public.budgets alter column wallet_id set not null;
alter table public.recurring alter column wallet_id set not null;

alter table public.transactions add constraint tx_transfer_fields check (
  type <> 'transfer' or (source_wallet_id is not null and destination_wallet_id is not null
                         and source_wallet_id <> destination_wallet_id and wallet_id = source_wallet_id
                         and transfer_id is not null)
);
alter table public.transactions add constraint tx_wallet_fields check (
  type = 'transfer' or (source_wallet_id is null and destination_wallet_id is null and transfer_id is null)
);

drop index public.budgets_room_category_key;
create unique index budgets_wallet_category_key on public.budgets
  (wallet_id, coalesce(category_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- -----------------------------------------------------------------------------
-- Row Level Security
-- -----------------------------------------------------------------------------

alter table public.wallets enable row level security;
alter table public.wallet_access enable row level security;

grant select on public.wallets, public.wallet_access to authenticated;
grant insert (room_id, name, icon, color, kind, owner_person_id, description, active, sort_order) on public.wallets to authenticated;
grant update (name, icon, color, description, active, sort_order) on public.wallets to authenticated;

create policy wallets_select on public.wallets for select to authenticated
  using (private.is_member(room_id));
create policy wallets_insert on public.wallets for insert to authenticated
  with check (private.is_member(room_id));
create policy wallets_update on public.wallets for update to authenticated
  using (private.can_manage_wallet(id)) with check (private.can_manage_wallet(id));

create policy wallet_access_select on public.wallet_access for select to authenticated
  using (private.is_member(room_id));

-- Transaksi: hanya terlihat bila wallet sumber atau tujuannya boleh dibaca
drop policy transactions_select on public.transactions;
drop policy transactions_insert on public.transactions;
drop policy transactions_update on public.transactions;

create policy transactions_select on public.transactions for select to authenticated
  using (private.is_member(room_id)
         and (private.can_read_wallet(wallet_id) or private.can_read_wallet(destination_wallet_id)));
create policy transactions_insert on public.transactions for insert to authenticated
  with check (private.is_member(room_id) and created_by = auth.uid()
              and private.can_write_wallet(wallet_id)
              and (type <> 'transfer' or private.can_read_wallet(destination_wallet_id)));
create policy transactions_update on public.transactions for update to authenticated
  using (private.is_member(room_id) and private.can_modify_tx(wallet_id, person_id))
  with check (private.is_member(room_id) and private.can_write_wallet(wallet_id)
              and (type <> 'transfer' or private.can_read_wallet(destination_wallet_id)));

-- Budget per wallet
drop policy budgets_all on public.budgets;
create policy budgets_select on public.budgets for select to authenticated
  using (private.is_member(room_id) and private.can_read_wallet(wallet_id));
create policy budgets_insert on public.budgets for insert to authenticated
  with check (private.is_member(room_id) and private.can_write_wallet(wallet_id));
create policy budgets_update on public.budgets for update to authenticated
  using (private.is_member(room_id) and private.can_write_wallet(wallet_id))
  with check (private.is_member(room_id) and private.can_write_wallet(wallet_id));
create policy budgets_delete on public.budgets for delete to authenticated
  using (private.is_member(room_id) and private.can_write_wallet(wallet_id));

-- Tagihan rutin per wallet
drop policy recurring_all on public.recurring;
create policy recurring_select on public.recurring for select to authenticated
  using (private.is_member(room_id) and private.can_read_wallet(wallet_id));
create policy recurring_insert on public.recurring for insert to authenticated
  with check (private.is_member(room_id) and private.can_write_wallet(wallet_id));
create policy recurring_update on public.recurring for update to authenticated
  using (private.is_member(room_id) and private.can_write_wallet(wallet_id))
  with check (private.is_member(room_id) and private.can_write_wallet(wallet_id));
create policy recurring_delete on public.recurring for delete to authenticated
  using (private.is_member(room_id) and private.can_write_wallet(wallet_id));

-- -----------------------------------------------------------------------------
-- RPC
-- -----------------------------------------------------------------------------

-- Ruang baru otomatis punya "Uang <nama>" (lewat trigger people) + "Tabungan Kita".
create or replace function public.create_room(
  p_room_name text, p_person_name text, p_device_name text,
  p_platform text default 'other', p_form_factor text default 'phone', p_user_agent text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_room uuid;
  v_person uuid;
  v_code text;
  v_count int;
begin
  if v_uid is null then
    raise exception 'NO_DEVICE_SESSION' using errcode = '42501';
  end if;
  select count(*) into v_count from public.rooms where created_by = v_uid and created_at > now() - interval '1 day';
  if v_count >= 5 then
    raise exception 'RATE_LIMITED' using errcode = 'P0001', hint = 'Terlalu banyak ruang dibuat hari ini.';
  end if;

  insert into public.rooms (name, created_by) values (btrim(p_room_name), v_uid) returning id into v_room;

  loop
    v_code := private.generate_access_code();
    begin
      insert into public.room_secrets (room_id, access_code, rotated_by) values (v_room, v_code, v_uid);
      exit;
    exception when unique_violation then
    end;
  end loop;

  set local duitkita.suppress_audit = 'on';
  insert into public.people (room_id, name, color) values (v_room, btrim(p_person_name), 1) returning id into v_person;
  insert into public.devices (room_id, device_id, person_id, device_name, platform, form_factor, user_agent, role)
  values (v_room, v_uid, v_person, btrim(p_device_name), coalesce(p_platform, 'other'), coalesce(p_form_factor, 'phone'),
          left(p_user_agent, 400), 'admin');
  insert into public.wallets (room_id, name, icon, color, kind, description, sort_order)
  values (v_room, 'Tabungan Kita', '🏦', 3, 'shared', 'Tabungan bersama', 100);
  perform private.seed_default_categories(v_room);
  set local duitkita.suppress_audit = 'off';

  perform private.log_activity(v_room, 'room.created', 'room', v_room, null,
    jsonb_build_object('name', btrim(p_room_name)));

  return jsonb_build_object('room_id', v_room, 'person_id', v_person, 'access_code', v_code);
end;
$$;

-- Atur siapa yang boleh melihat wallet pribadi (hanya pemilik wallet).
create or replace function public.set_wallet_viewer(p_wallet uuid, p_person uuid, p_visible boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  w public.wallets;
  v_name text;
begin
  select * into w from public.wallets where id = p_wallet;
  if w.id is null or w.kind <> 'personal' or private.wallet_role(p_wallet) is distinct from 'owner' then
    raise exception 'FORBIDDEN' using errcode = '42501', hint = 'Hanya pemilik wallet yang bisa mengatur akses.';
  end if;
  if p_person = w.owner_person_id then
    raise exception 'INVALID' using errcode = 'P0001', hint = 'Pemilik selalu punya akses.';
  end if;
  select name into v_name from public.people where id = p_person and room_id = w.room_id;
  if v_name is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if p_visible then
    insert into public.wallet_access (wallet_id, room_id, person_id, role)
    values (w.id, w.room_id, p_person, 'viewer') on conflict do nothing;
  else
    delete from public.wallet_access where wallet_id = w.id and person_id = p_person and role = 'viewer';
  end if;
  perform private.log_activity(w.room_id, 'wallet.access_changed', 'wallet', w.id, null,
    jsonb_build_object('name', w.name, 'person', v_name, 'visible', p_visible));
end;
$$;

-- Tagihan rutin: dicatat ke wallet tagihan.
create or replace function private.post_recurring_once(r public.recurring, p_due date, p_person uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := extensions.gen_random_uuid();
  v_tz text;
begin
  select timezone into v_tz from public.rooms where id = r.room_id;
  insert into public.transactions (id, room_id, type, amount, category_id, subcategory_id, necessity,
    payment_method, reason, note, occurred_at, person_id, recurring_id, recurring_due, created_by, wallet_id)
  values (v_id, r.room_id, r.type, r.amount, r.category_id, r.subcategory_id,
    case when r.type = 'expense' then r.necessity end,
    r.payment_method, 'Tagihan rutin: ' || r.name, r.note,
    ((p_due::timestamp + time '09:00') at time zone v_tz), p_person, r.id, p_due, auth.uid(), r.wallet_id)
  on conflict do nothing;
  if not found then
    return null;
  end if;
  return v_id;
end;
$$;

create or replace function public.pay_recurring(p_recurring uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  r public.recurring;
  v_tx uuid;
begin
  select * into r from public.recurring where id = p_recurring for update;
  if r.id is null or not private.is_member(r.room_id) or not private.can_write_wallet(r.wallet_id) then
    raise exception 'FORBIDDEN' using errcode = '42501', hint = 'Kamu hanya bisa melihat wallet tagihan ini.';
  end if;
  v_tx := private.post_recurring_once(r, r.next_due, private.my_person(r.room_id));
  update public.recurring set next_due = private.advance_due(r.next_due, r.frequency, r.start_date) where id = r.id;
  return v_tx;
end;
$$;

-- Pulihkan backup (format lama & baru). Wallet dicocokkan dengan id lalu nama.
create or replace function public.restore_backup(p_room uuid, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  person_map jsonb := '{}'::jsonb;
  cat_map jsonb := '{}'::jsonb;
  rec_map jsonb := '{}'::jsonb;
  wallet_map jsonb := '{}'::jsonb;
  item jsonb;
  v_id uuid;
  v_new uuid;
  v_parent uuid;
  v_owner uuid;
  v_me uuid;
  n_people int := 0; n_cats int := 0; n_tx int := 0; n_budgets int := 0; n_rec int := 0; n_skipped int := 0; n_wallets int := 0;
begin
  if not private.is_admin(p_room) then
    raise exception 'FORBIDDEN' using errcode = '42501', hint = 'Hanya admin ruang yang bisa memulihkan data.';
  end if;
  if p_payload ->> 'app' is distinct from 'duitkita' then
    raise exception 'INVALID_BACKUP' using errcode = 'P0001', hint = 'File ini bukan backup DUIT KITA.';
  end if;
  v_me := private.my_person(p_room);
  perform set_config('duitkita.suppress_audit', 'on', true);

  for item in select * from jsonb_array_elements(coalesce(p_payload -> 'people', '[]'::jsonb)) loop
    v_id := (item ->> 'id')::uuid;
    v_new := null;
    select id into v_new from public.people where room_id = p_room and (id = v_id or lower(btrim(name)) = lower(btrim(item ->> 'name')))
      order by (id = v_id) desc limit 1;
    if v_new is null then
      insert into public.people (room_id, name, avatar, color)
      values (p_room, btrim(item ->> 'name'), item ->> 'avatar', coalesce((item ->> 'color')::smallint, 1))
      returning id into v_new;
      n_people := n_people + 1;
    end if;
    person_map := person_map || jsonb_build_object(v_id::text, v_new);
  end loop;

  -- Wallet
  for item in select * from jsonb_array_elements(coalesce(p_payload -> 'wallets', '[]'::jsonb)) loop
    v_id := (item ->> 'id')::uuid;
    v_owner := (person_map ->> (item ->> 'owner_person_id'))::uuid;
    if item ->> 'kind' = 'personal' and v_owner is null then
      continue;
    end if;
    v_new := null;
    select id into v_new from public.wallets
     where room_id = p_room and (id = v_id or (lower(btrim(name)) = lower(btrim(item ->> 'name')) and kind = item ->> 'kind'
                                                and owner_person_id is not distinct from v_owner))
     order by (id = v_id) desc limit 1;
    if v_new is null and item ->> 'kind' = 'personal' then
      -- wallet pribadi utama orang tsb dibuat otomatis; pakai itu bila namanya "Uang <nama>"
      select id into v_new from public.wallets
       where room_id = p_room and kind = 'personal' and owner_person_id = v_owner and lower(name) = lower(btrim(item ->> 'name'));
    end if;
    if v_new is null then
      insert into public.wallets (room_id, name, icon, color, kind, owner_person_id, description, active, sort_order)
      values (p_room, btrim(item ->> 'name'), item ->> 'icon', coalesce((item ->> 'color')::smallint, 1), item ->> 'kind',
              case when item ->> 'kind' = 'personal' then v_owner end, item ->> 'description',
              coalesce((item ->> 'active')::boolean, true), coalesce((item ->> 'sort_order')::int, 0))
      returning id into v_new;
      n_wallets := n_wallets + 1;
    end if;
    wallet_map := wallet_map || jsonb_build_object(v_id::text, v_new);
  end loop;

  for item in
    select value from jsonb_array_elements(coalesce(p_payload -> 'categories', '[]'::jsonb))
    order by (value ->> 'parent_id') is not null, (value ->> 'sort_order')::int nulls last
  loop
    v_id := (item ->> 'id')::uuid;
    v_parent := case when item ->> 'parent_id' is null then null else (cat_map ->> (item ->> 'parent_id'))::uuid end;
    if item ->> 'parent_id' is not null and v_parent is null then
      continue;
    end if;
    v_new := null;
    select id into v_new from public.categories
     where room_id = p_room and (id = v_id or (kind = item ->> 'kind'
       and coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(v_parent, '00000000-0000-0000-0000-000000000000'::uuid)
       and lower(btrim(name)) = lower(btrim(item ->> 'name'))))
     order by (id = v_id) desc limit 1;
    if v_new is null then
      insert into public.categories (room_id, kind, parent_id, name, icon, color, default_necessity, sort_order, archived)
      values (p_room, item ->> 'kind', v_parent, btrim(item ->> 'name'), item ->> 'icon', (item ->> 'color')::smallint,
              item ->> 'default_necessity', coalesce((item ->> 'sort_order')::int, 0), coalesce((item ->> 'archived')::boolean, false))
      returning id into v_new;
      n_cats := n_cats + 1;
    end if;
    cat_map := cat_map || jsonb_build_object(v_id::text, v_new);
  end loop;

  for item in select * from jsonb_array_elements(coalesce(p_payload -> 'recurring', '[]'::jsonb)) loop
    v_id := (item ->> 'id')::uuid;
    if exists (select 1 from public.recurring where id = v_id and room_id = p_room) then
      v_new := v_id;
    else
      v_new := case when exists (select 1 from public.recurring where id = v_id)
                    then extensions.uuid_generate_v5(p_room, v_id::text) else v_id end;
      insert into public.recurring (id, room_id, name, type, amount, category_id, subcategory_id, necessity, payment_method,
        frequency, start_date, next_due, auto_post, active, note, wallet_id)
      values (v_new, p_room, item ->> 'name', item ->> 'type', (item ->> 'amount')::bigint,
        (cat_map ->> (item ->> 'category_id'))::uuid, (cat_map ->> (item ->> 'subcategory_id'))::uuid,
        item ->> 'necessity', item ->> 'payment_method', item ->> 'frequency', (item ->> 'start_date')::date,
        (item ->> 'next_due')::date, coalesce((item ->> 'auto_post')::boolean, false),
        coalesce((item ->> 'active')::boolean, true), item ->> 'note', (wallet_map ->> (item ->> 'wallet_id'))::uuid)
      on conflict do nothing;
      if found then n_rec := n_rec + 1; end if;
    end if;
    rec_map := rec_map || jsonb_build_object(v_id::text, v_new);
  end loop;

  for item in select * from jsonb_array_elements(coalesce(p_payload -> 'transactions', '[]'::jsonb)) loop
    v_id := (item ->> 'id')::uuid;
    if exists (select 1 from public.transactions where id = v_id and room_id = p_room) then
      n_skipped := n_skipped + 1;
      continue;
    end if;
    v_new := case when exists (select 1 from public.transactions where id = v_id)
                  then extensions.uuid_generate_v5(p_room, v_id::text) else v_id end;
    insert into public.transactions (id, room_id, type, amount, category_id, subcategory_id, necessity, reason, note,
      payment_method, occurred_at, person_id, from_person_id, to_person_id, receipt_path, recurring_id, recurring_due,
      created_by, created_at, deleted_at, wallet_id, source_wallet_id, destination_wallet_id)
    values (v_new, p_room, item ->> 'type', (item ->> 'amount')::bigint,
      (cat_map ->> (item ->> 'category_id'))::uuid, (cat_map ->> (item ->> 'subcategory_id'))::uuid,
      item ->> 'necessity', item ->> 'reason', item ->> 'note', item ->> 'payment_method',
      (item ->> 'occurred_at')::timestamptz,
      coalesce((person_map ->> (item ->> 'person_id'))::uuid, v_me),
      (person_map ->> (item ->> 'from_person_id'))::uuid, (person_map ->> (item ->> 'to_person_id'))::uuid,
      case when item ->> 'receipt_path' like p_room::text || '/%' then item ->> 'receipt_path' end,
      (rec_map ->> (item ->> 'recurring_id'))::uuid,
      case when rec_map ? (item ->> 'recurring_id') then (item ->> 'recurring_due')::date end,
      auth.uid(), coalesce((item ->> 'created_at')::timestamptz, now()), (item ->> 'deleted_at')::timestamptz,
      (wallet_map ->> (item ->> 'wallet_id'))::uuid,
      (wallet_map ->> (item ->> 'source_wallet_id'))::uuid,
      (wallet_map ->> (item ->> 'destination_wallet_id'))::uuid)
    on conflict do nothing;
    if found then n_tx := n_tx + 1; else n_skipped := n_skipped + 1; end if;
  end loop;

  for item in select * from jsonb_array_elements(coalesce(p_payload -> 'budgets', '[]'::jsonb)) loop
    if item ->> 'category_id' is not null and not (cat_map ? (item ->> 'category_id')) then
      continue;
    end if;
    insert into public.budgets (room_id, category_id, amount, wallet_id)
    values (p_room, (cat_map ->> (item ->> 'category_id'))::uuid, (item ->> 'amount')::bigint,
            (wallet_map ->> (item ->> 'wallet_id'))::uuid)
    on conflict do nothing;
    if found then n_budgets := n_budgets + 1; end if;
  end loop;

  perform set_config('duitkita.suppress_audit', 'off', true);
  perform private.log_activity(p_room, 'data.restored', 'room', p_room, null, null,
    jsonb_build_object('transactions', n_tx, 'skipped', n_skipped, 'people', n_people, 'categories', n_cats,
                       'budgets', n_budgets, 'recurring', n_rec, 'wallets', n_wallets, 'backup_date', p_payload ->> 'exported_at'));

  return jsonb_build_object('transactions', n_tx, 'skipped', n_skipped, 'people', n_people,
    'categories', n_cats, 'budgets', n_budgets, 'recurring', n_rec, 'wallets', n_wallets);
end;
$$;

-- -----------------------------------------------------------------------------
-- Hak eksekusi fungsi
-- -----------------------------------------------------------------------------

revoke all on all functions in schema public from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_member(uuid), private.is_admin(uuid),
  private.my_person(uuid), private.member_room_ids(),
  private.wallet_role(uuid), private.can_read_wallet(uuid), private.can_write_wallet(uuid),
  private.can_modify_tx(uuid, uuid), private.can_manage_wallet(uuid),
  private.person_wallet(uuid, uuid), private.fallback_wallet(uuid, uuid)
to authenticated;

grant execute on function
  public.create_room(text, text, text, text, text, text),
  public.preview_room(text),
  public.join_room(text, uuid, text, text, text, text, text),
  public.touch_device(uuid, text, text, text),
  public.rename_device(uuid, uuid, text),
  public.revoke_device(uuid, uuid),
  public.set_device_role(uuid, uuid, text),
  public.rotate_access_code(uuid),
  public.pay_recurring(uuid),
  public.process_due_recurring(uuid),
  public.restore_backup(uuid, jsonb),
  public.set_wallet_viewer(uuid, uuid, boolean)
to authenticated;

-- -----------------------------------------------------------------------------
-- Realtime
-- -----------------------------------------------------------------------------

alter table public.wallet_access replica identity full;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.wallets, public.wallet_access;
  end if;
end $$;

notify pgrst, 'reload schema';
