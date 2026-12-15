-- 1028 · Conciliación bancaria: el «pago recibido» de una tarjeta se concilia con el débito «PAGO TDC» del banco
-- (pedido de María José, 14 dic 2026). Reversa: supabase/rollbacks/1022_rollback.sql. Se puede correr dos veces. Necesita la 1012.
--
-- Es un traspaso entre dos cuentas propias: la pareja de una línea es OTRA línea (`linea_par_id`), clase `tarjeta`. Al
-- confirmarla quedan conciliadas las dos y no se crea nada en el libro.

alter table conc_pares add column if not exists linea_par_id uuid references conc_lineas(id) on delete cascade;

alter table conc_pares drop constraint if exists conc_pares_clase_check;
alter table conc_pares drop constraint if exists conc_pares_partes_check;
alter table conc_pares add constraint conc_pares_clase_check check (clase in ('movimiento', 'cobro', 'orden', 'delivery', 'retiro', 'pago_compra', 'pago_financiamiento', 'tarjeta'));
alter table conc_pares add constraint conc_pares_partes_check check (
  (case clase
    when 'movimiento' then movimiento_id is not null
    when 'cobro' then cobro_id is not null
    when 'orden' then orden_id is not null
    when 'delivery' then del_repartidor_id is not null and del_semana is not null
    when 'retiro' then retiro_id is not null
    when 'pago_compra' then pago_compra_id is not null
    when 'pago_financiamiento' then pago_financiamiento_id is not null
    when 'tarjeta' then linea_par_id is not null and linea_par_id <> linea_id
    else false
  end)
  and num_nonnulls(movimiento_id, cobro_id, orden_id, del_repartidor_id, retiro_id, pago_compra_id, pago_financiamiento_id, linea_par_id) = 1
);

drop index if exists conc_pares_sin_repetir;
create unique index if not exists conc_pares_sin_repetir on conc_pares (
  linea_id,
  coalesce(movimiento_id::text, cobro_id::text, orden_id::text, retiro_id::text, pago_compra_id::text, pago_financiamiento_id::text, linea_par_id::text, del_repartidor_id::text || '|' || (del_semana - date '2000-01-01')::text || '|' || coalesce(del_unidad_id::text, ''))
) where estado <> 'descartado';

-- Una línea es la pareja confirmada de una sola línea.
create unique index if not exists conc_pares_linea_par_una_vez on conc_pares (linea_par_id) where clase = 'tarjeta' and estado = 'confirmado';

notify pgrst, 'reload schema';

-- Revisión: debe decir «quedó».
select case
  when exists (select 1 from information_schema.columns where table_name = 'conc_pares' and column_name = 'linea_par_id')
  then 'quedó: el pago de una tarjeta se puede conciliar con su débito del banco'
  else 'FALTA: no se creó conc_pares.linea_par_id'
end as resultado;
