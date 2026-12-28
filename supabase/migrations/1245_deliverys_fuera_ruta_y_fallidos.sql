-- Deliverys (28 dic 2026, pedido de María José para empezar a usar la app de deliverys el 30 dic):
-- 1. La tarifa fuera de ruta de cada delivery ($4.00; Deimibel $5.00), que se cambia en Control de envíos › datos del recibo.
-- 2. La aprobación de los fallidos: un fallido se paga solo con su evidencia y aprobado por Despacho en Control de envíos. Queda quién lo decidió,
--    cuándo y, si no se aprueba, el motivo (lo ve el repartidor). Sin decidir (null) = por aprobar: la semana no se cierra con fallidos por aprobar.
-- Sin tablas nuevas: solo columnas en `despacho_deliverys` y `mon_despachos` (ya protegidas por espacio). La lectura de Monday no toca estas columnas.
-- Se puede correr más de una vez.
-- Reversa: supabase/rollbacks/1245_rollback.sql

alter table despacho_deliverys add column if not exists tarifa_fuera_ruta numeric(8,2);
update despacho_deliverys set tarifa_fuera_ruta = case when tarifa_entrega >= 5 then 5 else 4 end where tarifa_fuera_ruta is null;

alter table mon_despachos add column if not exists fallido_revision text;
alter table mon_despachos add column if not exists fallido_revision_motivo text;
alter table mon_despachos add column if not exists fallido_revisado_por uuid;
alter table mon_despachos add column if not exists fallido_revisado_por_nombre text;
alter table mon_despachos add column if not exists fallido_revisado_en timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'mon_despachos_fallido_revision_check') then
    alter table mon_despachos add constraint mon_despachos_fallido_revision_check check (fallido_revision is null or fallido_revision in ('aprobado', 'rechazado'));
  end if;
end $$;

notify pgrst, 'reload schema';

select 'quedó: tarifa fuera de ruta y aprobación de fallidos' as resultado,
  (select count(*) from despacho_deliverys where tarifa_fuera_ruta is not null) as deliverys_con_fuera_de_ruta,
  (select count(*) from despacho_deliverys) as deliverys,
  (select count(*) from information_schema.columns where table_name = 'mon_despachos' and column_name like 'fallido_revis%') as columnas_de_fallidos_5;
