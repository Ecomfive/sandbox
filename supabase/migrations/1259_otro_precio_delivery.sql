-- 1259 · «El cliente dice otro precio» (29 dic 2026, pedido de María José, Ficha A4 y App 5). Reversa: supabase/rollbacks/1259_rollback.sql.
-- Se puede correr dos veces.
--
-- El delivery no decide el monto: desde su app manda el precio que dice el cliente con la foto del chat (las dos obligatorias). Atención al cliente lo ve
-- al momento en Pedidos de tienda y decide: aprobar, poner otro monto (con el motivo) o no aprobar. Aprobado, el «por cobrar» de la fila y el cobro
-- esperado del pedido quedan en el monto aprobado (el cierre y la conciliación comparan contra ese). Queda el original, el aprobado, la foto, quién y cuándo.
-- Solo columnas en mon_despachos (ya protegida por espacio). La lectura de Monday no toca estas columnas.
set local lock_timeout = '5s';

alter table mon_despachos add column if not exists precio_estado text;
alter table mon_despachos add column if not exists precio_orden_id uuid;
alter table mon_despachos add column if not exists precio_original numeric(12, 2);
alter table mon_despachos add column if not exists precio_cliente numeric(12, 2);
alter table mon_despachos add column if not exists precio_foto text;
alter table mon_despachos add column if not exists precio_pedido_en timestamptz;
alter table mon_despachos add column if not exists precio_pedido_por text;
alter table mon_despachos add column if not exists precio_aprobado numeric(12, 2);
alter table mon_despachos add column if not exists precio_motivo text;
alter table mon_despachos add column if not exists precio_resuelto_por_nombre text;
alter table mon_despachos add column if not exists precio_resuelto_en timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'mon_despachos_precio_estado_check') then
    alter table mon_despachos add constraint mon_despachos_precio_estado_check check (precio_estado is null or precio_estado in ('pendiente', 'aprobado', 'no_aprobado'));
  end if;
end $$;

-- Lo que lee Pedidos de tienda cada 30 segundos: solo los que esperan respuesta.
create index if not exists mon_despachos_precio_pendiente_idx on mon_despachos (precio_pedido_en) where precio_estado = 'pendiente';

notify pgrst, 'reload schema';

select 'quedó: el cliente dice otro precio' as resultado,
  (select count(*) from information_schema.columns where table_name = 'mon_despachos' and column_name like 'precio\_%') as columnas_nuevas_11,
  (select count(*) from pg_constraint where conname = 'mon_despachos_precio_estado_check') as regla_1,
  (select count(*) from pg_indexes where indexname = 'mon_despachos_precio_pendiente_idx') as indice_1;
