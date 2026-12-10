-- 1011 · Conciliación bancaria: un depósito de Dropi se vincula con su retiro cerrado (pedido de María José, 9 dic 2026).
-- Reversa: supabase/rollbacks/1011_rollback.sql. Se puede correr dos veces.
--
-- El depósito «DROPI SAS» del banco es un retiro que ya está Cerrado y Consolidado en Conciliación de Retiros. Ahora la
-- conciliación bancaria lo propone como coincidencia (clase `retiro`) y, al confirmarla, la línea queda conciliada SIN crear
-- nada en el libro (el ingreso ya está registrado por su lado; crearlo otra vez lo duplicaría).

alter table conc_pares add column if not exists retiro_id uuid references retiros(id) on delete cascade;

alter table conc_pares drop constraint if exists conc_pares_clase_check;
alter table conc_pares drop constraint if exists conc_pares_partes_check;
alter table conc_pares add constraint conc_pares_clase_check check (clase in ('movimiento', 'cobro', 'orden', 'delivery', 'retiro'));
alter table conc_pares add constraint conc_pares_partes_check check (
  (clase = 'movimiento' and movimiento_id is not null and cobro_id is null and orden_id is null and del_repartidor_id is null and retiro_id is null)
  or (clase = 'cobro' and cobro_id is not null and movimiento_id is null and orden_id is null and del_repartidor_id is null and retiro_id is null)
  or (clase = 'orden' and orden_id is not null and movimiento_id is null and cobro_id is null and del_repartidor_id is null and retiro_id is null)
  or (clase = 'delivery' and del_repartidor_id is not null and del_semana is not null and movimiento_id is null and cobro_id is null and orden_id is null and retiro_id is null)
  or (clase = 'retiro' and retiro_id is not null and movimiento_id is null and cobro_id is null and orden_id is null and del_repartidor_id is null)
);

-- La misma parte no se propone dos veces para la misma línea (ahora también un retiro).
drop index if exists conc_pares_sin_repetir;
create unique index if not exists conc_pares_sin_repetir on conc_pares (
  linea_id,
  coalesce(movimiento_id::text, cobro_id::text, orden_id::text, retiro_id::text, del_repartidor_id::text || '|' || (del_semana - date '2000-01-01')::text || '|' || coalesce(del_unidad_id::text, ''))
) where estado <> 'descartado';

-- Un retiro se vincula con un solo depósito.
create unique index if not exists conc_pares_retiro_una_vez on conc_pares (retiro_id) where clase = 'retiro' and estado = 'confirmado';

notify pgrst, 'reload schema';

-- Revisión: debe decir «quedó».
select case
  when exists (select 1 from information_schema.columns where table_name = 'conc_pares' and column_name = 'retiro_id')
  then 'quedó: los depósitos de Dropi se pueden vincular con su retiro'
  else 'NO quedó: revisa el error de arriba'
end as resultado;
