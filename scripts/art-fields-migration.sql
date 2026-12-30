-- Run once in the existing Supabase project's SQL Editor before deploying the art form.
alter table public.sales add column if not exists art_item text check (art_item in ('Painting', 'Ornament'));
alter table public.sales add column if not exists art_size text check (char_length(art_size) <= 120);
grant insert (art_item, art_size), update (art_item, art_size) on public.sales to authenticated;
