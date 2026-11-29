-- =============================================================================
-- DUIT KITA — skema database Supabase (Postgres 15+)
--
-- Model keamanan tanpa login:
--   * Setiap perangkat mendapat identitas anonim dari Supabase Auth
--     (signInAnonymously). auth.uid() = Device ID, JWT = session token.
--   * Perangkat baru bisa masuk ke sebuah Finance Room hanya lewat RPC
--     create_room / join_room yang memvalidasi kode akses acak.
--   * Semua tabel memakai Row Level Security: perangkat hanya bisa membaca
--     data ruang tempat ia terdaftar dan belum dicabut aksesnya.
--   * Semua perubahan penting dicatat oleh trigger ke activity_log
--     (klien tidak punya hak menulis/menghapus log).
-- =============================================================================

create extension if not exists pgcrypto with schema extensions;
create extension if not exists "uuid-ossp" with schema extensions;

create schema if not exists private;
revoke all on schema private from public;

-- -----------------------------------------------------------------------------
-- Tabel
-- -----------------------------------------------------------------------------

create table public.rooms (
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (char_length(btrim(name)) between 1 and 60),
  timezone        text not null default 'Asia/Jakarta',
  leak_threshold  bigint not null default 50000 check (leak_threshold between 1000 and 10000000),
  created_by      uuid not null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- Kode akses dipisah dari tabel rooms supaya hak aksesnya bisa diatur tersendiri.
create table public.room_secrets (
  room_id      uuid primary key references public.rooms(id) on delete cascade,
  access_code  text not null unique check (access_code ~ '^DK-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$'),
  rotated_at   timestamptz not null default now(),
  rotated_by   uuid
);

-- Orang (pengguna) di dalam ruang. Satu orang bisa punya beberapa perangkat.
create table public.people (
  id           uuid primary key default gen_random_uuid(),
  room_id      uuid not null references public.rooms(id) on delete cascade,
  name         text not null check (char_length(btrim(name)) between 1 and 40),
  avatar       text check (char_length(avatar) <= 16),
  avatar_path  text,
  color        smallint not null default 1 check (color between 1 and 6),
  created_at   timestamptz not null default now(),
  unique (room_id, id),
  constraint avatar_path_in_room check (avatar_path is null or avatar_path like room_id::text || '/%')
);
create unique index people_room_name_key on public.people (room_id, lower(btrim(name)));

-- Perangkat yang terhubung ke ruang. device_id = auth.uid() perangkat tersebut.
create table public.devices (
  id            uuid primary key default gen_random_uuid(),
  room_id       uuid not null references public.rooms(id) on delete cascade,
  device_id     uuid not null references auth.users(id) on delete cascade,
  person_id     uuid not null,
  device_name   text not null check (char_length(btrim(device_name)) between 1 and 40),
  platform      text not null default 'other' check (platform in ('android','ios','windows','macos','linux','other')),
  form_factor   text not null default 'phone' check (form_factor in ('phone','tablet','desktop')),
  user_agent    text check (char_length(user_agent) <= 400),
  role          text not null default 'member' check (role in ('admin','member')),
  joined_at     timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  revoked_at    timestamptz,
  revoked_by    uuid,
  unique (room_id, device_id),
  foreign key (room_id, person_id) references public.people(room_id, id)
);
create index devices_device_id_idx on public.devices (device_id) where revoked_at is null;

create table public.categories (
  id                 uuid primary key default gen_random_uuid(),
  room_id            uuid not null references public.rooms(id) on delete cascade,
  kind               text not null check (kind in ('income','expense')),
  parent_id          uuid,
  name               text not null check (char_length(btrim(name)) between 1 and 40),
  icon               text check (char_length(icon) <= 16),
  color              smallint check (color between 1 and 6),
  default_necessity  text check (default_necessity in ('need','want')),
  sort_order         integer not null default 0,
  archived           boolean not null default false,
  is_default         boolean not null default false,
  created_at         timestamptz not null default now(),
  unique (room_id, id),
  foreign key (room_id, parent_id) references public.categories(room_id, id)
);
create unique index categories_unique_name on public.categories
  (room_id, kind, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(btrim(name)));

create table public.recurring (
  id              uuid primary key default gen_random_uuid(),
  room_id         uuid not null references public.rooms(id) on delete cascade,
  name            text not null check (char_length(btrim(name)) between 1 and 60),
  type            text not null default 'expense' check (type in ('income','expense')),
  amount          bigint not null check (amount > 0 and amount <= 1000000000000),
  category_id     uuid,
  subcategory_id  uuid,
  necessity       text check (necessity in ('need','want')),
  payment_method  text check (payment_method in ('cash','bank','qris','ewallet','debit','credit','gojek','grab','other')),
  frequency       text not null check (frequency in ('weekly','monthly','yearly')),
  start_date      date not null,
  next_due        date not null,
  auto_post       boolean not null default false,
  active          boolean not null default true,
  note            text check (char_length(note) <= 300),
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (room_id, id),
  foreign key (room_id, category_id) references public.categories(room_id, id),
  foreign key (room_id, subcategory_id) references public.categories(room_id, id),
  constraint recurring_expense_fields check (type <> 'expense' or (necessity is not null and category_id is not null)),
  constraint recurring_income_fields check (type <> 'income' or (category_id is not null and necessity is null))
);

create table public.transactions (
  id              uuid primary key,              -- dibuat di klien: idempoten untuk sinkronisasi offline
  room_id         uuid not null references public.rooms(id) on delete cascade,
  type            text not null check (type in ('income','expense','transfer')),
  amount          bigint not null check (amount > 0 and amount <= 1000000000000),
  category_id     uuid,
  subcategory_id  uuid,
  necessity       text check (necessity in ('need','want')),
  reason          text check (char_length(reason) <= 200),
  note            text check (char_length(note) <= 500),
  payment_method  text check (payment_method in ('cash','bank','qris','ewallet','debit','credit','gojek','grab','other')),
  occurred_at     timestamptz not null,
  person_id       uuid not null,                 -- dicatat oleh
  from_person_id  uuid,                          -- transfer internal
  to_person_id    uuid,
  receipt_path    text,
  recurring_id    uuid,
  recurring_due   date,
  created_by      uuid not null default auth.uid(),
  updated_by      uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz,
  deleted_by      uuid,
  version         integer not null default 1,
  unique (room_id, id),
  foreign key (room_id, category_id)    references public.categories(room_id, id),
  foreign key (room_id, subcategory_id) references public.categories(room_id, id),
  foreign key (room_id, person_id)      references public.people(room_id, id),
  foreign key (room_id, from_person_id) references public.people(room_id, id),
  foreign key (room_id, to_person_id)   references public.people(room_id, id),
  foreign key (room_id, recurring_id)   references public.recurring(room_id, id) on delete set null (recurring_id),
  constraint tx_expense_fields  check (type <> 'expense'  or (necessity is not null and category_id is not null)),
  constraint tx_income_fields   check (type <> 'income'   or category_id is not null),
  constraint tx_necessity_only_expense check (type = 'expense' or necessity is null),
  constraint tx_transfer_fields check (type <> 'transfer' or (from_person_id is not null and to_person_id is not null and from_person_id <> to_person_id)),
  constraint tx_receipt_in_room check (receipt_path is null or receipt_path like room_id::text || '/%')
);
create index transactions_room_time_idx on public.transactions (room_id, occurred_at desc) where deleted_at is null;
create unique index transactions_recurring_once on public.transactions (recurring_id, recurring_due) where recurring_id is not null;

create table public.budgets (
  id           uuid primary key default gen_random_uuid(),
  room_id      uuid not null references public.rooms(id) on delete cascade,
  category_id  uuid,                              -- null = budget total pengeluaran
  amount       bigint not null check (amount > 0 and amount <= 1000000000000),
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  foreign key (room_id, category_id) references public.categories(room_id, id)
);
create unique index budgets_room_category_key on public.budgets
  (room_id, coalesce(category_id, '00000000-0000-0000-0000-000000000000'::uuid));

create table public.activity_log (
  id            bigint generated always as identity primary key,
  room_id       uuid not null references public.rooms(id) on delete cascade,
  actor_device  uuid,
  actor_person  uuid,
  actor_name    text,
  action        text not null,
  entity        text,
  entity_id     uuid,
  before        jsonb,
  after         jsonb,
  meta          jsonb,
  created_at    timestamptz not null default now()
);
create index activity_room_time_idx on public.activity_log (room_id, created_at desc);
create index activity_entity_idx on public.activity_log (entity_id);

-- Percobaan join (untuk rate limiting). Tidak terekspos ke API.
create table private.join_attempts (
  id            bigint generated always as identity primary key,
  device_id     uuid not null,
  success       boolean not null,
  attempted_at  timestamptz not null default now()
);
create index join_attempts_device_idx on private.join_attempts (device_id, attempted_at desc);

-- -----------------------------------------------------------------------------
-- Fungsi bantu (private)
-- -----------------------------------------------------------------------------

create or replace function private.is_member(p_room uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.devices d
    where d.room_id = p_room and d.device_id = auth.uid() and d.revoked_at is null
  );
$$;

create or replace function private.is_admin(p_room uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.devices d
    where d.room_id = p_room and d.device_id = auth.uid() and d.revoked_at is null and d.role = 'admin'
  );
$$;

create or replace function private.my_person(p_room uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select d.person_id from public.devices d
  where d.room_id = p_room and d.device_id = auth.uid() and d.revoked_at is null
  limit 1;
$$;

-- Daftar room_id (teks) milik perangkat ini — dipakai policy Storage.
create or replace function private.member_room_ids()
returns setof text language sql stable security definer set search_path = '' as $$
  select d.room_id::text from public.devices d
  where d.device_id = auth.uid() and d.revoked_at is null;
$$;

grant usage on schema private to authenticated;
grant execute on function private.is_member(uuid), private.is_admin(uuid),
  private.my_person(uuid), private.member_room_ids() to authenticated;

-- Kode akses: DK-XXXX-XXXX-XXXX (alfabet tanpa karakter yang mirip: 0/O, 1/I/L)
-- 31^12 ≈ 7,9 × 10^17 kombinasi.
create or replace function private.generate_access_code()
returns text language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  bytes bytea;
  code text := 'DK-';
  i int;
begin
  bytes := extensions.gen_random_bytes(24);
  for i in 0..11 loop
    -- 24 byte → 12 karakter; dua byte per karakter supaya bias modulo kecil
    code := code || substr(alphabet, 1 + ((get_byte(bytes, i * 2) * 256 + get_byte(bytes, i * 2 + 1)) % 31), 1);
    if i in (3, 7) then code := code || '-'; end if;
  end loop;
  return code;
end;
$$;

create or replace function private.normalize_code(p_code text)
returns text language sql immutable set search_path = '' as $$
  select case
    when length(c) = 14 and left(c, 2) = 'DK'
      then 'DK-' || substr(c, 3, 4) || '-' || substr(c, 7, 4) || '-' || substr(c, 11, 4)
    when length(c) = 12
      then 'DK-' || substr(c, 1, 4) || '-' || substr(c, 5, 4) || '-' || substr(c, 9, 4)
    else null end
  from (select regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g') as c) s;
$$;

-- Batasi tebak-tebakan kode: maks 8 percobaan gagal per perangkat per 15 menit.
create or replace function private.check_join_rate_limit()
returns void language plpgsql security definer set search_path = '' as $$
declare
  failures int;
begin
  select count(*) into failures from private.join_attempts
  where device_id = auth.uid() and success = false and attempted_at > now() - interval '15 minutes';
  if failures >= 8 then
    raise exception 'RATE_LIMITED' using errcode = 'P0001',
      hint = 'Terlalu banyak percobaan kode yang salah. Coba lagi dalam 15 menit.';
  end if;
end;
$$;

create or replace function private.record_join_attempt(p_success boolean)
returns void language sql security definer set search_path = '' as $$
  insert into private.join_attempts (device_id, success) values (auth.uid(), p_success);
  delete from private.join_attempts where attempted_at < now() - interval '1 day';
$$;

-- Catat aktivitas. Aktor diambil dari auth.uid() (perangkat yang sedang memanggil).
create or replace function private.log_activity(
  p_room uuid, p_action text, p_entity text, p_entity_id uuid,
  p_before jsonb default null, p_after jsonb default null, p_meta jsonb default null
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_person uuid;
  v_name text;
begin
  if coalesce(current_setting('duitkita.suppress_audit', true), '') = 'on' then
    return;
  end if;
  select d.person_id, p.name into v_person, v_name
  from public.devices d join public.people p on p.id = d.person_id
  where d.room_id = p_room and d.device_id = auth.uid()
  limit 1;
  insert into public.activity_log (room_id, actor_device, actor_person, actor_name, action, entity, entity_id, before, after, meta)
  values (p_room, auth.uid(), v_person, coalesce(v_name, 'Sistem'), p_action, p_entity, p_entity_id, p_before, p_after, p_meta);
end;
$$;

-- Hanya kolom yang bermakna bagi pengguna yang masuk ke log.
create or replace function private.tx_snapshot(t public.transactions)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'type', t.type, 'amount', t.amount, 'category_id', t.category_id, 'subcategory_id', t.subcategory_id,
    'necessity', t.necessity, 'reason', t.reason, 'note', t.note, 'payment_method', t.payment_method,
    'occurred_at', t.occurred_at, 'person_id', t.person_id, 'from_person_id', t.from_person_id,
    'to_person_id', t.to_person_id, 'receipt_path', t.receipt_path
  );
$$;

create or replace function private.jsonb_changed(a jsonb, b jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(k, jsonb_build_array(a -> k, b -> k)), '{}'::jsonb)
  from (select jsonb_object_keys(coalesce(a, '{}'::jsonb) || coalesce(b, '{}'::jsonb)) as k) keys
  where (a -> k) is distinct from (b -> k);
$$;

create or replace function private.seed_default_categories(p_room uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  parent uuid;
begin
  -- Pengeluaran: (nama, ikon, warna, kebutuhan default, urutan, subkategori[])
  insert into public.categories (room_id, kind, name, icon, color, default_necessity, sort_order, is_default)
  values (p_room, 'expense', 'Makanan', '🍜', 2, null, 10, true) returning id into parent;
  insert into public.categories (room_id, kind, parent_id, name, default_necessity, sort_order, is_default)
  select p_room, 'expense', parent, n, nec, o, true
  from (values ('Makan','need',1),('Jajan','want',2),('Nongkrong','want',3),('Minuman','want',4),('Cafe','want',5)) v(n, nec, o);

  insert into public.categories (room_id, kind, name, icon, color, default_necessity, sort_order, is_default)
  values (p_room, 'expense', 'Transportasi', '🚗', 3, 'need', 20, true) returning id into parent;
  insert into public.categories (room_id, kind, parent_id, name, default_necessity, sort_order, is_default)
  select p_room, 'expense', parent, n, 'need', o, true
  from (values ('Gojek',1),('Grab',2),('Bensin',3),('Parkir',4),('Tol',5),('Transportasi umum',6)) v(n, o);

  insert into public.categories (room_id, kind, name, icon, color, default_necessity, sort_order, is_default)
  values (p_room, 'expense', 'Kebutuhan', '🏠', 1, 'need', 30, true) returning id into parent;
  insert into public.categories (room_id, kind, parent_id, name, default_necessity, sort_order, is_default)
  select p_room, 'expense', parent, n, 'need', o, true
  from (values ('Belanja',1),('Listrik',2),('Internet',3),('Pulsa',4),('Rumah',5),('Kesehatan',6),('Obat',7),('Pendidikan',8)) v(n, o);

  insert into public.categories (room_id, kind, name, icon, color, default_necessity, sort_order, is_default)
  values (p_room, 'expense', 'Keinginan', '🛍️', 4, 'want', 40, true) returning id into parent;
  insert into public.categories (room_id, kind, parent_id, name, default_necessity, sort_order, is_default)
  select p_room, 'expense', parent, n, 'want', o, true
  from (values ('Shopping',1),('Fashion',2),('Game',3),('Hiburan',4),('Hobi',5),('Nongkrong',6)) v(n, o);

  insert into public.categories (room_id, kind, name, icon, color, default_necessity, sort_order, is_default)
  values (p_room, 'expense', 'Lainnya', '💳', 6, null, 50, true) returning id into parent;
  insert into public.categories (room_id, kind, parent_id, name, default_necessity, sort_order, is_default)
  select p_room, 'expense', parent, n, nec, o, true
  from (values ('Hadiah','want',1),('Sedekah','need',2),('Keperluan mendadak','need',3),('Lainnya',null,4)) v(n, nec, o);

  -- Sumber pendapatan
  insert into public.categories (room_id, kind, name, icon, color, sort_order, is_default)
  select p_room, 'income', n, i, 1, o, true
  from (values ('Gaji','💼',1),('Freelance','💻',2),('Bisnis','🏪',3),('Bonus','🎉',4),
               ('Transfer','🔁',5),('Hadiah','🎁',6),('Lainnya','➕',7)) v(n, i, o);
end;
$$;

-- -----------------------------------------------------------------------------
-- Trigger: validasi & audit
-- -----------------------------------------------------------------------------

-- Validasi yang berlaku untuk perubahan langsung dari klien (role authenticated).
-- Fungsi RPC (security definer) berjalan sebagai pemilik sehingga tidak terkena aturan ini.
create or replace function private.transactions_before_write()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_person uuid;
begin
  if current_user in ('authenticated', 'anon') then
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
  if new.type <> 'transfer' then
    new.from_person_id := null;
    new.to_person_id := null;
  end if;
  if new.type = 'transfer' then
    new.category_id := null;
    new.subcategory_id := null;
    new.payment_method := coalesce(new.payment_method, 'other');
  end if;
  return new;
end;
$$;

create trigger transactions_before_write
  before insert or update on public.transactions
  for each row execute function private.transactions_before_write();

create or replace function private.transactions_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  diff jsonb;
begin
  if tg_op = 'INSERT' then
    perform private.log_activity(new.room_id, 'transaction.created', 'transaction', new.id, null, private.tx_snapshot(new));
  elsif tg_op = 'UPDATE' then
    if old.deleted_at is null and new.deleted_at is not null then
      perform private.log_activity(new.room_id, 'transaction.deleted', 'transaction', new.id, private.tx_snapshot(old), null);
    elsif old.deleted_at is not null and new.deleted_at is null then
      perform private.log_activity(new.room_id, 'transaction.restored', 'transaction', new.id, null, private.tx_snapshot(new));
    else
      diff := private.jsonb_changed(private.tx_snapshot(old), private.tx_snapshot(new));
      if diff <> '{}'::jsonb then
        perform private.log_activity(new.room_id, 'transaction.updated', 'transaction', new.id,
          private.tx_snapshot(old), private.tx_snapshot(new), jsonb_build_object('changed', diff));
      end if;
    end if;
  end if;
  return null;
end;
$$;

create trigger transactions_audit
  after insert or update on public.transactions
  for each row execute function private.transactions_audit();

create or replace function private.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger budgets_touch before update on public.budgets
  for each row execute function private.touch_updated_at();
create trigger recurring_touch before update on public.recurring
  for each row execute function private.touch_updated_at();
create trigger rooms_touch before update on public.rooms
  for each row execute function private.touch_updated_at();

create or replace function private.generic_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_room uuid := coalesce(new.room_id, old.room_id);
  v_old jsonb := case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) - 'created_at' - 'updated_at' - 'created_by' end;
  v_new jsonb := case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) - 'created_at' - 'updated_at' - 'created_by' end;
  v_action text := tg_argv[0] || case tg_op when 'INSERT' then '.created' when 'UPDATE' then '.updated' else '.deleted' end;
begin
  if tg_op = 'UPDATE' and v_old = v_new then
    return null;
  end if;
  perform private.log_activity(v_room, v_action, tg_argv[0], coalesce(new.id, old.id), v_old, v_new,
    case when tg_op = 'UPDATE' then jsonb_build_object('changed', private.jsonb_changed(v_old, v_new)) end);
  return null;
end;
$$;

create trigger budgets_audit after insert or update or delete on public.budgets
  for each row execute function private.generic_audit('budget');
create trigger recurring_audit after insert or update or delete on public.recurring
  for each row execute function private.generic_audit('recurring');
create trigger categories_audit after insert or update on public.categories
  for each row execute function private.generic_audit('category');

-- Kategori: subkategori harus berjenis sama dengan induknya & hanya 2 level.
create or replace function private.categories_validate()
returns trigger language plpgsql set search_path = '' as $$
declare
  p record;
begin
  if new.parent_id is not null then
    select kind, parent_id into p from public.categories where id = new.parent_id;
    if p.kind is distinct from new.kind or p.parent_id is not null then
      raise exception 'INVALID_PARENT_CATEGORY' using errcode = '23514';
    end if;
  end if;
  if tg_op = 'UPDATE' then
    new.room_id := old.room_id;
    new.kind := old.kind;
    new.is_default := old.is_default;
  elsif current_user in ('authenticated', 'anon') then
    new.is_default := false;
  end if;
  return new;
end;
$$;

create trigger categories_validate before insert or update on public.categories
  for each row execute function private.categories_validate();

-- Transaksi: subkategori harus anak dari kategori yang dipilih, jenis harus cocok.
create or replace function private.transactions_validate_category()
returns trigger language plpgsql set search_path = '' as $$
declare
  c record;
  s record;
begin
  if new.category_id is not null then
    select kind, parent_id into c from public.categories where id = new.category_id;
    if c.parent_id is not null or c.kind <> (case new.type when 'income' then 'income' else 'expense' end) then
      raise exception 'INVALID_CATEGORY' using errcode = '23514';
    end if;
  end if;
  if new.subcategory_id is not null then
    select parent_id into s from public.categories where id = new.subcategory_id;
    if s.parent_id is distinct from new.category_id then
      raise exception 'INVALID_SUBCATEGORY' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

create trigger transactions_validate_category before insert or update on public.transactions
  for each row execute function private.transactions_validate_category();
create trigger recurring_validate_category before insert or update on public.recurring
  for each row execute function private.transactions_validate_category();

-- -----------------------------------------------------------------------------
-- Row Level Security
-- -----------------------------------------------------------------------------

alter table public.rooms         enable row level security;
alter table public.room_secrets  enable row level security;
alter table public.people        enable row level security;
alter table public.devices       enable row level security;
alter table public.categories    enable row level security;
alter table public.transactions  enable row level security;
alter table public.recurring     enable row level security;
alter table public.budgets       enable row level security;
alter table public.activity_log  enable row level security;

-- Cabut semua hak bawaan, lalu beri seminimal mungkin.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all functions in schema public from anon, authenticated, public;

grant select on public.rooms, public.room_secrets, public.people, public.devices, public.categories,
  public.transactions, public.recurring, public.budgets, public.activity_log to authenticated;
grant update (name, leak_threshold) on public.rooms to authenticated;
grant update (name, avatar, avatar_path, color) on public.people to authenticated;
grant insert, update on public.categories to authenticated;
grant insert, update on public.transactions to authenticated;
grant insert, update, delete on public.recurring, public.budgets to authenticated;

create policy rooms_select on public.rooms for select to authenticated
  using (private.is_member(id));
create policy rooms_update on public.rooms for update to authenticated
  using (private.is_admin(id)) with check (private.is_admin(id));

create policy secrets_select on public.room_secrets for select to authenticated
  using (private.is_member(room_id));

create policy people_select on public.people for select to authenticated
  using (private.is_member(room_id));
create policy people_update on public.people for update to authenticated
  using (private.is_admin(room_id) or id = private.my_person(room_id))
  with check (private.is_admin(room_id) or id = private.my_person(room_id));

-- Perangkat selalu bisa membaca barisnya sendiri (untuk tahu jika aksesnya dicabut).
create policy devices_select on public.devices for select to authenticated
  using (private.is_member(room_id) or device_id = auth.uid());

create policy categories_select on public.categories for select to authenticated
  using (private.is_member(room_id));
create policy categories_insert on public.categories for insert to authenticated
  with check (private.is_member(room_id));
create policy categories_update on public.categories for update to authenticated
  using (private.is_member(room_id)) with check (private.is_member(room_id));

create policy transactions_select on public.transactions for select to authenticated
  using (private.is_member(room_id));
create policy transactions_insert on public.transactions for insert to authenticated
  with check (private.is_member(room_id) and created_by = auth.uid());
create policy transactions_update on public.transactions for update to authenticated
  using (private.is_member(room_id)) with check (private.is_member(room_id));

create policy recurring_all on public.recurring for all to authenticated
  using (private.is_member(room_id)) with check (private.is_member(room_id));

create policy budgets_all on public.budgets for all to authenticated
  using (private.is_member(room_id)) with check (private.is_member(room_id));

create policy activity_select on public.activity_log for select to authenticated
  using (private.is_member(room_id));

-- -----------------------------------------------------------------------------
-- RPC (dipanggil dari aplikasi)
-- -----------------------------------------------------------------------------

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
  -- Cegah spam: maks 5 ruang dibuat per perangkat per hari.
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
      -- sangat jarang; ulangi dengan kode baru
    end;
  end loop;

  insert into public.people (room_id, name, color) values (v_room, btrim(p_person_name), 1) returning id into v_person;
  insert into public.devices (room_id, device_id, person_id, device_name, platform, form_factor, user_agent, role)
  values (v_room, v_uid, v_person, btrim(p_device_name), coalesce(p_platform, 'other'), coalesce(p_form_factor, 'phone'),
          left(p_user_agent, 400), 'admin');

  set local duitkita.suppress_audit = 'on';
  perform private.seed_default_categories(v_room);
  set local duitkita.suppress_audit = 'off';

  perform private.log_activity(v_room, 'room.created', 'room', v_room, null,
    jsonb_build_object('name', btrim(p_room_name)));

  return jsonb_build_object('room_id', v_room, 'person_id', v_person, 'access_code', v_code);
end;
$$;

-- Lihat ruang sebelum bergabung (nama ruang + daftar orang) — wajib kode yang benar.
create or replace function public.preview_room(p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_room public.rooms;
  v_code text := private.normalize_code(p_code);
begin
  if auth.uid() is null then
    raise exception 'NO_DEVICE_SESSION' using errcode = '42501';
  end if;
  perform private.check_join_rate_limit();
  select r.* into v_room from public.room_secrets s join public.rooms r on r.id = s.room_id
  where s.access_code = v_code;
  if v_room.id is null then
    -- jangan raise: percobaan gagal harus tetap tersimpan untuk rate limiting
    perform private.record_join_attempt(false);
    return jsonb_build_object('error', 'INVALID_CODE');
  end if;
  return jsonb_build_object(
    'room_name', v_room.name,
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'avatar', p.avatar, 'color', p.color) order by p.created_at)
                        from public.people p where p.room_id = v_room.id), '[]'::jsonb),
    'already_member', exists (select 1 from public.devices d where d.room_id = v_room.id and d.device_id = auth.uid() and d.revoked_at is null),
    'revoked', exists (select 1 from public.devices d where d.room_id = v_room.id and d.device_id = auth.uid() and d.revoked_at is not null)
  );
end;
$$;

create or replace function public.join_room(
  p_code text, p_person_id uuid, p_person_name text, p_device_name text,
  p_platform text default 'other', p_form_factor text default 'phone', p_user_agent text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_room uuid;
  v_person uuid;
  v_existing public.devices;
  v_active int;
  v_people int;
begin
  if v_uid is null then
    raise exception 'NO_DEVICE_SESSION' using errcode = '42501';
  end if;
  perform private.check_join_rate_limit();

  select s.room_id into v_room from public.room_secrets s where s.access_code = private.normalize_code(p_code);
  if v_room is null then
    perform private.record_join_attempt(false);
    return jsonb_build_object('error', 'INVALID_CODE');
  end if;

  select * into v_existing from public.devices where room_id = v_room and device_id = v_uid;
  if v_existing.id is not null then
    if v_existing.revoked_at is not null then
      raise exception 'DEVICE_REVOKED' using errcode = 'P0001', hint = 'Akses perangkat ini sudah dicabut oleh admin ruang.';
    end if;
    return jsonb_build_object('room_id', v_room, 'person_id', v_existing.person_id, 'already_member', true);
  end if;

  select count(*) into v_active from public.devices where room_id = v_room and revoked_at is null;
  if v_active >= 12 then
    raise exception 'ROOM_FULL' using errcode = 'P0001', hint = 'Ruang ini sudah memiliki terlalu banyak perangkat aktif.';
  end if;

  if p_person_id is not null then
    select id into v_person from public.people where id = p_person_id and room_id = v_room;
  end if;
  if v_person is null then
    if coalesce(btrim(p_person_name), '') = '' then
      raise exception 'NAME_REQUIRED' using errcode = 'P0001', hint = 'Isi nama kamu.';
    end if;
    select id into v_person from public.people where room_id = v_room and lower(btrim(name)) = lower(btrim(p_person_name));
    if v_person is null then
      select count(*) into v_people from public.people where room_id = v_room;
      insert into public.people (room_id, name, color) values (v_room, btrim(p_person_name), 1 + (v_people % 6)::smallint)
      returning id into v_person;
    end if;
  end if;

  insert into public.devices (room_id, device_id, person_id, device_name, platform, form_factor, user_agent, role)
  values (v_room, v_uid, v_person, btrim(p_device_name), coalesce(p_platform, 'other'), coalesce(p_form_factor, 'phone'),
          left(p_user_agent, 400), 'member');
  perform private.record_join_attempt(true);
  perform private.log_activity(v_room, 'device.joined', 'device', v_uid, null,
    jsonb_build_object('device_name', btrim(p_device_name), 'platform', p_platform));

  return jsonb_build_object('room_id', v_room, 'person_id', v_person, 'already_member', false);
end;
$$;

create or replace function public.touch_device(
  p_room uuid, p_platform text default null, p_form_factor text default null, p_user_agent text default null
) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.devices
     set last_seen_at = now(),
         platform = coalesce(p_platform, platform),
         form_factor = coalesce(p_form_factor, form_factor),
         user_agent = coalesce(left(p_user_agent, 400), user_agent)
   where room_id = p_room and device_id = auth.uid() and revoked_at is null;
end;
$$;

create or replace function public.rename_device(p_room uuid, p_device_row uuid, p_name text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_target public.devices;
begin
  select * into v_target from public.devices where id = p_device_row and room_id = p_room;
  if v_target.id is null or not private.is_member(p_room)
     or (v_target.device_id <> auth.uid() and not private.is_admin(p_room)) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 40 then
    raise exception 'INVALID_NAME' using errcode = 'P0001', hint = 'Nama perangkat 1–40 karakter.';
  end if;
  update public.devices set device_name = btrim(p_name) where id = p_device_row;
  perform private.log_activity(p_room, 'device.renamed', 'device', v_target.device_id,
    jsonb_build_object('device_name', v_target.device_name), jsonb_build_object('device_name', btrim(p_name)));
end;
$$;

create or replace function public.revoke_device(p_room uuid, p_device_row uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_target public.devices;
  v_admins int;
  v_active int;
begin
  select * into v_target from public.devices where id = p_device_row and room_id = p_room and revoked_at is null;
  if v_target.id is null or not private.is_member(p_room)
     or (v_target.device_id <> auth.uid() and not private.is_admin(p_room)) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if v_target.role = 'admin' then
    select count(*) into v_admins from public.devices where room_id = p_room and revoked_at is null and role = 'admin';
    select count(*) into v_active from public.devices where room_id = p_room and revoked_at is null;
    if v_admins <= 1 and v_active > 1 then
      raise exception 'LAST_ADMIN' using errcode = 'P0001',
        hint = 'Jadikan perangkat lain admin terlebih dahulu.';
    end if;
  end if;
  perform private.log_activity(p_room,
    case when v_target.device_id = auth.uid() then 'device.left' else 'device.revoked' end,
    'device', v_target.device_id, jsonb_build_object('device_name', v_target.device_name), null);
  update public.devices set revoked_at = now(), revoked_by = auth.uid() where id = p_device_row;
end;
$$;

create or replace function public.set_device_role(p_room uuid, p_device_row uuid, p_role text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_target public.devices;
  v_admins int;
begin
  if not private.is_admin(p_room) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if p_role not in ('admin', 'member') then
    raise exception 'INVALID_ROLE' using errcode = 'P0001';
  end if;
  select * into v_target from public.devices where id = p_device_row and room_id = p_room and revoked_at is null;
  if v_target.id is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_target.role = 'admin' and p_role = 'member' then
    select count(*) into v_admins from public.devices where room_id = p_room and revoked_at is null and role = 'admin';
    if v_admins <= 1 then
      raise exception 'LAST_ADMIN' using errcode = 'P0001', hint = 'Ruang harus punya minimal satu admin.';
    end if;
  end if;
  update public.devices set role = p_role where id = p_device_row;
  perform private.log_activity(p_room, 'device.role_changed', 'device', v_target.device_id,
    jsonb_build_object('role', v_target.role, 'device_name', v_target.device_name),
    jsonb_build_object('role', p_role, 'device_name', v_target.device_name));
end;
$$;

create or replace function public.rotate_access_code(p_room uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_code text;
begin
  if not private.is_admin(p_room) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  loop
    v_code := private.generate_access_code();
    begin
      update public.room_secrets set access_code = v_code, rotated_at = now(), rotated_by = auth.uid()
       where room_id = p_room;
      exit;
    exception when unique_violation then
    end;
  end loop;
  perform private.log_activity(p_room, 'room.code_rotated', 'room', p_room, null, null);
  return v_code;
end;
$$;

-- Tanggal jatuh tempo berikutnya.
create or replace function private.advance_due(p_date date, p_freq text, p_anchor date)
returns date language sql immutable set search_path = '' as $$
  select case p_freq
    when 'weekly' then p_date + 7
    when 'monthly' then
      -- pertahankan tanggal jangkar (mis. 31 → akhir bulan jika bulan lebih pendek)
      least(
        (date_trunc('month', p_date) + interval '1 month')::date + (extract(day from p_anchor)::int - 1),
        ((date_trunc('month', p_date) + interval '2 month')::date - 1)
      )
    else (p_date + interval '1 year')::date
  end;
$$;

-- Catat satu kejadian tagihan rutin sebagai transaksi (idempoten per tanggal jatuh tempo).
create or replace function private.post_recurring_once(r public.recurring, p_due date, p_person uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := extensions.gen_random_uuid();
  v_tz text;
begin
  select timezone into v_tz from public.rooms where id = r.room_id;
  insert into public.transactions (id, room_id, type, amount, category_id, subcategory_id, necessity,
    payment_method, reason, note, occurred_at, person_id, recurring_id, recurring_due, created_by)
  values (v_id, r.room_id, r.type, r.amount, r.category_id, r.subcategory_id,
    case when r.type = 'expense' then r.necessity end,
    r.payment_method, 'Tagihan rutin: ' || r.name, r.note,
    ((p_due::timestamp + time '09:00') at time zone v_tz), p_person, r.id, p_due, auth.uid())
  on conflict do nothing;
  if not found then
    return null;
  end if;
  return v_id;
end;
$$;

-- Bayar/catat tagihan rutin yang jatuh tempo sekarang (tombol "Catat").
create or replace function public.pay_recurring(p_recurring uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  r public.recurring;
  v_tx uuid;
begin
  select * into r from public.recurring where id = p_recurring for update;
  if r.id is null or not private.is_member(r.room_id) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  v_tx := private.post_recurring_once(r, r.next_due, private.my_person(r.room_id));
  update public.recurring set next_due = private.advance_due(r.next_due, r.frequency, r.start_date) where id = r.id;
  return v_tx;
end;
$$;

-- Proses semua tagihan rutin otomatis yang sudah jatuh tempo (dipanggil saat aplikasi dibuka).
create or replace function public.process_due_recurring(p_room uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  r public.recurring;
  v_today date;
  v_person uuid;
  v_count int := 0;
  v_guard int;
begin
  if not private.is_member(p_room) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  select (now() at time zone timezone)::date into v_today from public.rooms where id = p_room;
  v_person := private.my_person(p_room);
  for r in select * from public.recurring
           where room_id = p_room and active and auto_post and next_due <= v_today
           for update skip locked loop
    v_guard := 0;
    while r.next_due <= v_today and v_guard < 24 loop
      if private.post_recurring_once(r, r.next_due, v_person) is not null then
        v_count := v_count + 1;
      end if;
      r.next_due := private.advance_due(r.next_due, r.frequency, r.start_date);
      v_guard := v_guard + 1;
    end loop;
    update public.recurring set next_due = r.next_due where id = r.id;
  end loop;
  return v_count;
end;
$$;

-- Pulihkan data dari file backup (sudah didekripsi di perangkat).
-- Idempoten: data yang sudah ada dilewati, sehingga restore berulang tidak menggandakan transaksi.
create or replace function public.restore_backup(p_room uuid, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  person_map jsonb := '{}'::jsonb;
  cat_map jsonb := '{}'::jsonb;
  rec_map jsonb := '{}'::jsonb;
  item jsonb;
  v_id uuid;
  v_new uuid;
  v_parent uuid;
  v_me uuid;
  n_people int := 0; n_cats int := 0; n_tx int := 0; n_budgets int := 0; n_rec int := 0; n_skipped int := 0;
begin
  if not private.is_admin(p_room) then
    raise exception 'FORBIDDEN' using errcode = '42501', hint = 'Hanya admin ruang yang bisa memulihkan data.';
  end if;
  if p_payload ->> 'app' is distinct from 'duitkita' then
    raise exception 'INVALID_BACKUP' using errcode = 'P0001', hint = 'File ini bukan backup DUIT KITA.';
  end if;
  v_me := private.my_person(p_room);
  perform set_config('duitkita.suppress_audit', 'on', true);

  -- Orang: cocokkan berdasarkan id lalu nama
  for item in select * from jsonb_array_elements(coalesce(p_payload -> 'people', '[]'::jsonb)) loop
    v_id := (item ->> 'id')::uuid;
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

  -- Kategori: induk dulu, lalu subkategori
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

  -- Tagihan rutin
  for item in select * from jsonb_array_elements(coalesce(p_payload -> 'recurring', '[]'::jsonb)) loop
    v_id := (item ->> 'id')::uuid;
    if exists (select 1 from public.recurring where id = v_id and room_id = p_room) then
      v_new := v_id;
    else
      v_new := case when exists (select 1 from public.recurring where id = v_id)
                    then extensions.uuid_generate_v5(p_room, v_id::text) else v_id end;
      insert into public.recurring (id, room_id, name, type, amount, category_id, subcategory_id, necessity, payment_method,
        frequency, start_date, next_due, auto_post, active, note)
      values (v_new, p_room, item ->> 'name', item ->> 'type', (item ->> 'amount')::bigint,
        (cat_map ->> (item ->> 'category_id'))::uuid, (cat_map ->> (item ->> 'subcategory_id'))::uuid,
        item ->> 'necessity', item ->> 'payment_method', item ->> 'frequency', (item ->> 'start_date')::date,
        (item ->> 'next_due')::date, coalesce((item ->> 'auto_post')::boolean, false),
        coalesce((item ->> 'active')::boolean, true), item ->> 'note')
      on conflict do nothing;
      if found then n_rec := n_rec + 1; end if;
    end if;
    rec_map := rec_map || jsonb_build_object(v_id::text, v_new);
  end loop;

  -- Transaksi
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
      created_by, created_at, deleted_at)
    values (v_new, p_room, item ->> 'type', (item ->> 'amount')::bigint,
      (cat_map ->> (item ->> 'category_id'))::uuid, (cat_map ->> (item ->> 'subcategory_id'))::uuid,
      item ->> 'necessity', item ->> 'reason', item ->> 'note', item ->> 'payment_method',
      (item ->> 'occurred_at')::timestamptz,
      coalesce((person_map ->> (item ->> 'person_id'))::uuid, v_me),
      (person_map ->> (item ->> 'from_person_id'))::uuid, (person_map ->> (item ->> 'to_person_id'))::uuid,
      case when item ->> 'receipt_path' like p_room::text || '/%' then item ->> 'receipt_path' end,
      (rec_map ->> (item ->> 'recurring_id'))::uuid,
      case when rec_map ? (item ->> 'recurring_id') then (item ->> 'recurring_due')::date end,
      auth.uid(), coalesce((item ->> 'created_at')::timestamptz, now()), (item ->> 'deleted_at')::timestamptz)
    on conflict do nothing;
    if found then n_tx := n_tx + 1; else n_skipped := n_skipped + 1; end if;
  end loop;

  -- Budget
  for item in select * from jsonb_array_elements(coalesce(p_payload -> 'budgets', '[]'::jsonb)) loop
    if item ->> 'category_id' is not null and not (cat_map ? (item ->> 'category_id')) then
      continue;
    end if;
    insert into public.budgets (room_id, category_id, amount)
    values (p_room, (cat_map ->> (item ->> 'category_id'))::uuid, (item ->> 'amount')::bigint)
    on conflict do nothing;
    if found then n_budgets := n_budgets + 1; end if;
  end loop;

  perform set_config('duitkita.suppress_audit', 'off', true);
  perform private.log_activity(p_room, 'data.restored', 'room', p_room, null, null,
    jsonb_build_object('transactions', n_tx, 'skipped', n_skipped, 'people', n_people, 'categories', n_cats,
                       'budgets', n_budgets, 'recurring', n_rec, 'backup_date', p_payload ->> 'exported_at'));

  return jsonb_build_object('transactions', n_tx, 'skipped', n_skipped, 'people', n_people,
    'categories', n_cats, 'budgets', n_budgets, 'recurring', n_rec);
end;
$$;

-- Fungsi baru otomatis bisa dieksekusi PUBLIC/anon: cabut, lalu beri ke perangkat terdaftar saja.
revoke all on all functions in schema public from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_member(uuid), private.is_admin(uuid),
  private.my_person(uuid), private.member_room_ids() to authenticated;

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
  public.restore_backup(uuid, jsonb)
to authenticated;

-- -----------------------------------------------------------------------------
-- Realtime
-- -----------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table
      public.rooms, public.people, public.devices, public.categories, public.transactions,
      public.recurring, public.budgets, public.activity_log, public.room_secrets;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- Storage: foto struk & avatar (bucket privat, path = <room_id>/...)
-- -----------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "receipts_select_member" on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and (storage.foldername(name))[1] in (select private.member_room_ids()));
create policy "receipts_insert_member" on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts' and (storage.foldername(name))[1] in (select private.member_room_ids()));
create policy "receipts_update_member" on storage.objects for update to authenticated
  using (bucket_id = 'receipts' and (storage.foldername(name))[1] in (select private.member_room_ids()));
create policy "receipts_delete_member" on storage.objects for delete to authenticated
  using (bucket_id = 'receipts' and (storage.foldername(name))[1] in (select private.member_room_ids()));

-- Muat ulang cache skema API
notify pgrst, 'reload schema';
