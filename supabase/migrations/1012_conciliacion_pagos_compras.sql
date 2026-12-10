-- 1012 · Conciliación bancaria: un débito del banco se concilia con un pago de Compras › Pagos asignados (idea de María José, 10 dic 2026).
-- Reversa: supabase/rollbacks/1012_rollback.sql. Se puede correr dos veces. Necesita la 1009 (comprobantes de pagos) y la 1011.
--
-- Una transferencia paga varias órdenes de compra. La conciliación propone el pago (clase `pago_compra`) y, al confirmarlo,
-- el sistema crea en el libro una línea por orden (código ECOM, orden, proveedor) y otra por la diferencia de cambio o
-- comisión, para que sume lo del banco.

alter table conc_pares add column if not exists pago_compra_id uuid references compras_pagos_comprobantes(id) on delete cascade;

alter table conc_pares drop constraint if exists conc_pares_clase_check;
alter table conc_pares drop constraint if exists conc_pares_partes_check;
alter table conc_pares add constraint conc_pares_clase_check check (clase in ('movimiento', 'cobro', 'orden', 'delivery', 'retiro', 'pago_compra'));
alter table conc_pares add constraint conc_pares_partes_check check (
  (clase = 'movimiento' and movimiento_id is not null and cobro_id is null and orden_id is null and del_repartidor_id is null and retiro_id is null and pago_compra_id is null)
  or (clase = 'cobro' and cobro_id is not null and movimiento_id is null and orden_id is null and del_repartidor_id is null and retiro_id is null and pago_compra_id is null)
  or (clase = 'orden' and orden_id is not null and movimiento_id is null and cobro_id is null and del_repartidor_id is null and retiro_id is null and pago_compra_id is null)
  or (clase = 'delivery' and del_repartidor_id is not null and del_semana is not null and movimiento_id is null and cobro_id is null and orden_id is null and retiro_id is null and pago_compra_id is null)
  or (clase = 'retiro' and retiro_id is not null and movimiento_id is null and cobro_id is null and orden_id is null and del_repartidor_id is null and pago_compra_id is null)
  or (clase = 'pago_compra' and pago_compra_id is not null and movimiento_id is null and cobro_id is null and orden_id is null and del_repartidor_id is null and retiro_id is null)
);

-- La misma parte no se propone dos veces para la misma línea (ahora también un pago de compras).
drop index if exists conc_pares_sin_repetir;
create unique index if not exists conc_pares_sin_repetir on conc_pares (
  linea_id,
  coalesce(movimiento_id::text, cobro_id::text, orden_id::text, retiro_id::text, pago_compra_id::text, del_repartidor_id::text || '|' || (del_semana - date '2000-01-01')::text || '|' || coalesce(del_unidad_id::text, ''))
) where estado <> 'descartado';

-- Un pago de compras se vincula con un solo débito del banco.
create unique index if not exists conc_pares_pago_compra_una_vez on conc_pares (pago_compra_id) where clase = 'pago_compra' and estado = 'confirmado';

-- La línea de diferencia del desglose: de más en el banco (comisión o cambio en contra) o de menos (cambio a favor).
insert into fin_tipos (nombre, seccion, signo, orden) values
  ('Diferencia de cambio o comisión en pago de compras', 'finanzas', -1, 472),
  ('Diferencia de cambio a favor en pago de compras', 'otros', 1, 527)
on conflict (nombre) do nothing;

notify pgrst, 'reload schema';

-- Revisión: debe decir «quedó».
select case
  when exists (select 1 from information_schema.columns where table_name = 'conc_pares' and column_name = 'pago_compra_id')
   and (select count(*) from fin_tipos where nombre in ('Diferencia de cambio o comisión en pago de compras', 'Diferencia de cambio a favor en pago de compras')) = 2
  then 'quedó: los pagos de compras se concilian con el banco y se desglosan en el libro'
  else 'NO quedó: revisa el error de arriba'
end as resultado;
