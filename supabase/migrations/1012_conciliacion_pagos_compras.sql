-- 1012 · Conciliación bancaria: un débito del banco se concilia con un pago de Compras › Pagos asignados (idea de María José, 10 dic 2026).
-- Reversa: supabase/rollbacks/1012_rollback.sql. Se puede correr dos veces. Necesita la 1009 (comprobantes de pagos) y la 1011.
--
-- Una transferencia paga varias órdenes de compra. La conciliación propone el pago (clase `pago_compra`) y, al confirmarlo,
-- el sistema crea en el libro una línea por orden (código ECOM, orden, proveedor) y otra por la diferencia de cambio o
-- comisión, para que sume lo del banco.

alter table conc_pares add column if not exists pago_compra_id uuid references compras_pagos_comprobantes(id) on delete cascade;
-- Lo mismo con un pago por lote de Financiamientos (PAG-0002): la devolución al financista.
alter table conc_pares add column if not exists pago_financiamiento_id uuid references fin_financiamiento_pagos(id) on delete cascade;

alter table conc_pares drop constraint if exists conc_pares_clase_check;
alter table conc_pares drop constraint if exists conc_pares_partes_check;
alter table conc_pares add constraint conc_pares_clase_check check (clase in ('movimiento', 'cobro', 'orden', 'delivery', 'retiro', 'pago_compra', 'pago_financiamiento'));
-- Cada clase lleva su parte y ninguna otra.
alter table conc_pares add constraint conc_pares_partes_check check (
  (case clase
    when 'movimiento' then movimiento_id is not null
    when 'cobro' then cobro_id is not null
    when 'orden' then orden_id is not null
    when 'delivery' then del_repartidor_id is not null and del_semana is not null
    when 'retiro' then retiro_id is not null
    when 'pago_compra' then pago_compra_id is not null
    when 'pago_financiamiento' then pago_financiamiento_id is not null
    else false
  end)
  and num_nonnulls(movimiento_id, cobro_id, orden_id, del_repartidor_id, retiro_id, pago_compra_id, pago_financiamiento_id) = 1
);

-- La misma parte no se propone dos veces para la misma línea (ahora también un pago de compras o al financista).
drop index if exists conc_pares_sin_repetir;
create unique index if not exists conc_pares_sin_repetir on conc_pares (
  linea_id,
  coalesce(movimiento_id::text, cobro_id::text, orden_id::text, retiro_id::text, pago_compra_id::text, pago_financiamiento_id::text, del_repartidor_id::text || '|' || (del_semana - date '2000-01-01')::text || '|' || coalesce(del_unidad_id::text, ''))
) where estado <> 'descartado';

-- Un pago se vincula con un solo débito del banco.
create unique index if not exists conc_pares_pago_compra_una_vez on conc_pares (pago_compra_id) where clase = 'pago_compra' and estado = 'confirmado';
create unique index if not exists conc_pares_pago_financiamiento_una_vez on conc_pares (pago_financiamiento_id) where clase = 'pago_financiamiento' and estado = 'confirmado';

-- Los tres tipos de importación cambian de nombre (pedido de María José): son los mismos tipos, así que lo histórico
-- queda igual. Solo se renombra si el nombre nuevo no existe ya.
update fin_tipos set nombre = 'Importación - Pago directo al proveedor'
  where nombre = 'Importación - Compra de mercancia' and not exists (select 1 from fin_tipos where nombre = 'Importación - Pago directo al proveedor');
update fin_tipos set nombre = 'Importación - Pagado por financista'
  where nombre = 'Importación - Compra de mercancia FINANCIAMIENTO' and not exists (select 1 from fin_tipos where nombre = 'Importación - Pagado por financista');
update fin_tipos set nombre = 'Importación - Devolución al financista'
  where nombre = 'Importación - Compra de mercancia PAGO PRESTAMO' and not exists (select 1 from fin_tipos where nombre = 'Importación - Devolución al financista');

-- La diferencia en contra va al tipo «Diferencia de Cambio» que ya existe; a favor (el banco cobró de menos), a este.
insert into fin_tipos (nombre, seccion, signo, orden) values
  ('Diferencia de cambio a favor en pago de compras', 'otros', 1, 527)
on conflict (nombre) do nothing;
-- El tipo de una versión anterior de esta migración, si nadie lo usó.
delete from fin_tipos t where t.nombre = 'Diferencia de cambio o comisión en pago de compras' and not exists (select 1 from fin_movimientos m where m.tipo_id = t.id);

notify pgrst, 'reload schema';

-- Revisión: debe decir «quedó».
select case
  when (select count(*) from information_schema.columns where table_name = 'conc_pares' and column_name in ('pago_compra_id', 'pago_financiamiento_id')) = 2
   and (select count(*) from fin_tipos where nombre in ('Importación - Pago directo al proveedor', 'Importación - Pagado por financista', 'Importación - Devolución al financista', 'Diferencia de Cambio', 'Movimiento Bancario', 'Diferencia de cambio a favor en pago de compras')) = 6
   and (select count(*) from fin_unidades where nombre in ('INFORMACIÓN', 'ECOMFIVE')) >= 2
  then 'quedó: los pagos de compras y al financista se concilian con el banco y se desglosan clasificados en el libro'
  else 'NO quedó: revisa el error de arriba o si falta un tipo o una unidad'
end as resultado;
