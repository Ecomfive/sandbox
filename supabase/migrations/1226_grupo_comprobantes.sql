-- Tesorería › Entre países y Préstamos del grupo › comprobantes (26 dic 2026, pedido de Francis): uno o varios archivos (imagen o PDF) en cada movimiento, tanto en la
-- deuda inicial como en lo que se devuelve. Los archivos van en el bucket privado `fin-comprobantes` (migración 0925), carpeta `grupo/movimientos/`.
-- `comprobantes` es una lista [{ ruta, nombre, tipo }]. Soporte y Concepto no cambian. Lo que ya estaba queda sin comprobantes (lista vacía).
-- Solo suma una columna; se puede correr de nuevo sin efecto. Reversa: supabase/rollbacks/1226_rollback.sql.

alter table fin_grupo_movimientos add column if not exists comprobantes jsonb not null default '[]'::jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'fin_grupo_mov_comprobantes_lista' and conrelid = 'fin_grupo_movimientos'::regclass) then
    alter table fin_grupo_movimientos add constraint fin_grupo_mov_comprobantes_lista
      check (case when jsonb_typeof(comprobantes) = 'array' then jsonb_array_length(comprobantes) <= 10 else false end);
  end if;
end $$;

comment on column fin_grupo_movimientos.comprobantes is 'Comprobantes del movimiento: [{ ruta, nombre, tipo }] en el bucket fin-comprobantes, carpeta grupo/movimientos/. Hasta 10.';

notify pgrst, 'reload schema';

-- Revisión: debe decir «QUEDÓ».
select case when exists (
  select 1 from information_schema.columns
  where table_schema = 'public' and table_name = 'fin_grupo_movimientos' and column_name = 'comprobantes' and data_type = 'jsonb'
) and exists (select 1 from pg_constraint where conname = 'fin_grupo_mov_comprobantes_lista') then 'QUEDÓ' else 'FALTA' end as resultado;
