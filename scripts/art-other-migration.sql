-- Widen the existing artwork type constraint without changing any saved rows.
alter table public.sales
  drop constraint sales_art_item_check,
  add constraint sales_art_item_check check (art_item in ('Painting', 'Ornament', 'Other'));
