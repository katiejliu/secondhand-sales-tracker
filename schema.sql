begin;

create table if not exists public.purchases (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  source text not null check (char_length(btrim(source)) between 1 and 80),
  description text check (char_length(description) <= 1000),
  category text not null check (char_length(btrim(category)) between 1 and 40),
  bought_on date check (bought_on between date '1900-01-01' and date '9999-12-31'),
  purchase_year integer not null check (purchase_year between 1900 and 9999),
  currency text not null check (currency in ('USD', 'GBP', 'EUR', 'CAD', 'AUD', 'NZD')),
  cost integer check (cost between 0 and 999999999),
  needs_review boolean not null default false,
  import_key text check (import_key ~ '^(map:[a-f0-9]{16}:[0-9]{1,6}|local:[A-Za-z0-9-]{1,64})$'),
  unique (owner_id, id, currency),
  unique (owner_id, import_key),
  check (bought_on is null or extract(year from bought_on) = purchase_year)
);

create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  platform text not null check (char_length(btrim(platform)) between 1 and 40),
  description text check (char_length(description) <= 1000),
  category text not null check (char_length(btrim(category)) between 1 and 40),
  sold_on date check (sold_on between date '1900-01-01' and date '9999-12-31'),
  listing_url text check (char_length(listing_url) <= 2048 and listing_url ~ '^https://[^/@[:space:]]+([/?#][^[:space:]]*)?$'),
  sale_year integer not null check (sale_year between 1900 and 9999),
  sale_year_end integer,
  quantity integer check (quantity between 1 and 9999),
  mine boolean,
  import_key text check (import_key ~ '^((2025|2026):[0-9]{1,6}|csv:[a-f0-9]{64}:[0-9]{1,6}|map:[a-f0-9]{16}:[0-9]{1,6}|local:[A-Za-z0-9-]{1,64})$'),
  currency text not null check (currency in ('USD', 'GBP', 'EUR', 'CAD', 'AUD', 'NZD')),
  gross integer check (gross between 0 and 999999999),
  payout integer check (payout between -999999999 and 999999999),
  needs_review boolean not null default false,
  ledger text not null default 'resale' check (ledger in ('resale', 'art')),
  customer text check (char_length(customer) <= 120),
  art_item text check (art_item in ('Painting', 'Ornament', 'Other')),
  art_size text check (char_length(art_size) <= 120),
  notes text check (char_length(notes) <= 1000),
  fees integer not null default 0 check (fees between 0 and 999999999),
  shipping integer not null default 0 check (shipping between 0 and 999999999),
  item_cost integer not null default 0 check (item_cost between 0 and 999999999),
  purchase_id uuid unique,
  other integer not null default 0 check (other between 0 and 999999999),
  photo text check (char_length(photo) <= 240000 and photo ~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+={0,2}$'),
  has_photo boolean generated always as (photo is not null) stored,
  unique (owner_id, import_key),
  foreign key (owner_id, purchase_id, currency) references public.purchases (owner_id, id, currency),
  check (sold_on is null or extract(year from sold_on) = sale_year),
  check (payout is null or (gross = 0 and fees = 0)),
  check (purchase_id is null or (item_cost = 0 and quantity is not distinct from 1))
);

create table if not exists public.workbook_archives (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  filename text not null check (char_length(filename) between 1 and 255),
  created_at timestamptz not null default now(),
  checksum text not null check (checksum ~ '^[0-9a-f]{64}$'),
  contents text not null check (char_length(contents) between 4 and 6990508 and contents ~ '^[A-Za-z0-9+/]+={0,2}$'),
  unique (owner_id, checksum)
);

alter table public.sales add column if not exists ledger text not null default 'resale' check (ledger in ('resale', 'art'));
alter table public.sales add column if not exists customer text check (char_length(customer) <= 120);
alter table public.sales add column if not exists art_item text;
alter table public.sales drop constraint if exists sales_art_item_check;
alter table public.sales add constraint sales_art_item_check check (art_item in ('Painting', 'Ornament', 'Other'));
alter table public.sales add column if not exists art_size text check (char_length(art_size) <= 120);
alter table public.sales add column if not exists notes text check (char_length(notes) <= 1000);
-- A missing spreadsheet amount is stored as null (unknown), not as zero.
alter table public.purchases alter column cost drop not null;
alter table public.sales alter column gross drop not null;
-- Year ranges for undated rows (for example 2014–2015); each row is counted once, only when the whole range is included.
alter table public.sales add column if not exists sale_year_end integer;
alter table public.sales drop constraint if exists sales_year_range_check;
alter table public.sales add constraint sales_year_range_check check (sale_year_end is null or (sold_on is null and sale_year_end between sale_year + 1 and sale_year + 5));
-- Category before the category consolidation, kept so the change can be reviewed or reversed.
alter table public.sales add column if not exists original_category text;
-- Whether the item was sold from North Carolina; null means it was not recorded.
alter table public.sales add column if not exists sold_in_nc boolean;
-- Negative amounts record refunds or money paid out; they are kept as recorded.
alter table public.sales drop constraint if exists sales_payout_check;
alter table public.sales add constraint sales_payout_check check (payout between -999999999 and 999999999);

create index if not exists sales_owner_date_idx on public.sales (owner_id, sold_on desc, id desc);
create index if not exists purchases_owner_date_idx on public.purchases (owner_id, bought_on desc, id desc);
alter table public.sales enable row level security;
alter table public.purchases enable row level security;
alter table public.workbook_archives enable row level security;
revoke all on public.sales from public, anon, authenticated;
revoke all on public.purchases from public, anon, authenticated;
revoke all on public.workbook_archives from public, anon, authenticated;
grant select, delete on public.sales to authenticated;
grant insert (name, platform, description, category, sold_on, listing_url, sale_year, sale_year_end, quantity, mine, sold_in_nc, import_key, currency, gross, payout, needs_review, ledger, customer, art_item, art_size, notes, fees, shipping, item_cost, purchase_id, other, photo)
  on public.sales to authenticated;
grant update (name, platform, description, category, sold_on, listing_url, sale_year, sale_year_end, quantity, mine, sold_in_nc, currency, gross, payout, needs_review, ledger, customer, art_item, art_size, notes, fees, shipping, item_cost, purchase_id, other, photo)
  on public.sales to authenticated;
grant select, delete on public.purchases to authenticated;
grant insert (name, source, description, category, bought_on, purchase_year, currency, cost, needs_review, import_key) on public.purchases to authenticated;
grant update (name, source, description, category, bought_on, purchase_year, currency, cost, needs_review) on public.purchases to authenticated;
grant select, delete on public.workbook_archives to authenticated;
grant insert (filename, checksum, contents) on public.workbook_archives to authenticated;

drop policy if exists "Owners manage their own sales" on public.sales;
create policy "Owners manage their own sales" on public.sales
  for all to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

drop policy if exists "Owners manage their own purchases" on public.purchases;
create policy "Owners manage their own purchases" on public.purchases
  for all to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

drop policy if exists "Owners manage their own workbook archives" on public.workbook_archives;
create policy "Owners manage their own workbook archives" on public.workbook_archives
  for all to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

commit;
