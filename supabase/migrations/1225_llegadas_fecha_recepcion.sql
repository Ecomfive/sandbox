-- Llegadas a puerto › fecha de recepción (26 dic 2026, pedido de Hernán para Despacho): el día en que la mercancía se recibió de verdad, que Despacho confirma al archivar.
-- Va aparte de la fecha en que Compras la marcó en Llegada a Puerto (`creado_en`), que no se toca. Lo que ya estaba archivado queda sin fecha: se completa a mano, no se supone.
-- Solo suma una columna; se puede correr de nuevo sin efecto. Reversa: supabase/rollbacks/1225_rollback.sql.

alter table compras_llegada_items add column if not exists recepcionado_el date;

comment on column compras_llegada_items.recepcionado_el is 'Día en que Despacho recibió la mercancía (se pide al archivar en Llegadas a puerto). null = no se ha dicho.';

notify pgrst, 'reload schema';

-- Revisión: debe decir «QUEDÓ».
select case when exists (
  select 1 from information_schema.columns
  where table_schema = 'public' and table_name = 'compras_llegada_items' and column_name = 'recepcionado_el' and data_type = 'date'
) then 'QUEDÓ' else 'FALTA' end as resultado;
