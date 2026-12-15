-- 1023 · Préstamos del grupo: la tienda de cada lado (15 dic 2026, pedido de María José, Oceans).
-- «Quién lo pagó» del libro ya deja elegir una TIENDA de otra empresa del grupo (los gastos de la VISA de Wilmer son de
-- Nuvo Costa Rica y los paga Nuvo Panamá). La deuda sigue siendo entre las dos empresas (acreedor_id / deudor_id), y
-- estas dos columnas guardan qué tienda pagó y de qué tienda es el gasto. Se puede correr más de una vez.
-- Reversa: supabase/rollbacks/1023_rollback.sql

alter table fin_grupo_movimientos add column if not exists acreedor_unidad_id uuid references fin_unidades(id);
alter table fin_grupo_movimientos add column if not exists deudor_unidad_id uuid references fin_unidades(id);

comment on column fin_grupo_movimientos.acreedor_unidad_id is 'Tienda que pagó (opcional). La acreedora sigue siendo su empresa.';
comment on column fin_grupo_movimientos.deudor_unidad_id is 'Tienda dueña del gasto (opcional). La deudora sigue siendo su empresa.';

notify pgrst, 'reload schema';
