-- Pedidos Dropi (21 dic 2026, revisión de septiembre de María José): el listado de Dropi no trae la cantidad de cada producto ni lo que Dropi le paga al proveedor
-- por cada orden; el detalle de cada orden sí. La extensión 0.15.0 lo lee y esta migración le da dónde guardarlo:
--   1. `dropi_orden_lineas.cantidad_leida` y `precio_proveedor`: la cantidad real de cada producto (una orden de 3 unidades contaba 1). Una vez leída, la lectura diaria de
--      pedidos (que no la trae) ya no la pisa: lo cuida un disparador.
--   2. Tabla `dropi_orden_montos`: por orden, lo que Dropi paga al proveedor (`amount_earned_supplier`), el flete y el descuento de Dropi. Solo la lee el servidor.
--   3. `dropi_ordenes_sin_detalle(país, desde, hasta, máximo)`: las órdenes que todavía no se han leído al detalle (las entregadas sin pago esperado también), para pasárselas al lector.
--   4. `dropi_seguimiento_guias` con la alerta nueva `pago_distinto` («pago distinto del esperado»): una orden entregada cuyos pagos suman distinto de lo que Dropi dice que debe
--      pagar. Varios pagos que suman lo esperado no son alerta. Comprobado con 58 órdenes de septiembre (también de la B280): el pago esperado de Dropi = lo que entró a la billetera.
-- Se puede correr dos veces. Reversa: supabase/rollbacks/1065_rollback.sql.

alter table dropi_orden_lineas add column if not exists cantidad_leida boolean not null default false;
alter table dropi_orden_lineas add column if not exists precio_proveedor numeric(12, 2);
comment on column dropi_orden_lineas.cantidad_leida is 'true = la cantidad salió del detalle de la orden en Dropi (1065); la lectura diaria ya no la pisa.';

create or replace function dropi_orden_lineas_cuidar_cantidad() returns trigger
language plpgsql
as $$
begin
  -- Una línea con la cantidad ya leída: la lectura diaria (que manda 1) no la cambia. Releerla desde el detalle pasa por cantidad_leida = false.
  if old.cantidad_leida and new.cantidad_leida is not distinct from old.cantidad_leida then
    new.cantidad := old.cantidad;
    new.precio_proveedor := old.precio_proveedor;
  end if;
  return new;
end;
$$;
drop trigger if exists dropi_orden_lineas_cuidar_cantidad on dropi_orden_lineas;
create trigger dropi_orden_lineas_cuidar_cantidad before update on dropi_orden_lineas for each row execute function dropi_orden_lineas_cuidar_cantidad();

create table if not exists dropi_orden_montos (
  pais_id uuid not null references paises(id),
  orden_referencia text not null,
  -- Lo que Dropi paga al proveedor por la orden (`amount_earned_supplier`); null mientras no esté entregada.
  ganancia_proveedor numeric(12, 2),
  flete numeric(12, 2),
  descuento numeric(12, 2),
  leido_en timestamptz not null default now(),
  primary key (pais_id, orden_referencia)
);
alter table dropi_orden_montos enable row level security;
revoke all on table dropi_orden_montos from anon, authenticated;
grant select, insert, update, delete on table dropi_orden_montos to service_role;
comment on table dropi_orden_montos is 'Por orden de Dropi: lo que paga al proveedor, el flete y el descuento, leídos del detalle de la orden (1065). Solo servidor.';

create or replace function dropi_ordenes_sin_detalle(p_pais uuid, p_desde date, p_hasta date, p_max integer)
returns table (referencia text)
language sql
stable
security invoker
set search_path = public
as $$
  select x.referencia_externa
  from ordenes x
  left join dropi_orden_montos mo on mo.pais_id = x.pais_id and mo.orden_referencia = x.referencia_externa
  where x.pais_id = p_pais
    and x.plataforma_id = (select id from plataformas where nombre = 'Dropi')
    and x.fecha >= p_desde and x.fecha <= p_hasta
    and upper(btrim(x.estado)) not in ('CANCELADO', 'RECHAZADO', 'CANCELADO POR TRANSPORTADORA')
    and x.referencia_externa ~ '^[0-9]{1,12}$'
    and (mo.orden_referencia is null or (mo.ganancia_proveedor is null and upper(btrim(x.estado)) = 'ENTREGADO'))
  order by x.fecha, x.referencia_externa
  limit greatest(p_max, 0);
$$;
revoke execute on function dropi_ordenes_sin_detalle(uuid, date, date, integer) from public, anon, authenticated;
grant execute on function dropi_ordenes_sin_detalle(uuid, date, date, integer) to service_role;

create or replace function dropi_seguimiento_guias(p_pais uuid, p_desde date, p_hasta date)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with dropi as (select id from plataformas where nombre = 'Dropi'),
  o as (
    select x.referencia_externa as ref, upper(btrim(x.estado)) as estado, x.fecha, x.guia, x.bodega_id, x.monto
    from ordenes x
    where x.pais_id = p_pais and x.plataforma_id = (select id from dropi) and x.fecha >= p_desde and x.fecha <= p_hasta
  ),
  m as (
    select c.orden_referencia_externa as ref, c.dropi_id, c.fecha, upper(c.tipo) as tipo, abs(c.monto) as monto, c.descripcion,
           (upper(c.descripcion) like 'ENTRADA POR GANANCIA%' and upper(c.tipo) = 'ENTRADA') as es_pago,
           (upper(c.descripcion) like 'SALIDA POR CORRECCION DE ESTADO DE GUIA%') as es_correccion
    from historial_cartera c
    where c.pais_id = p_pais and c.plataforma_id = (select id from dropi)
      and c.orden_referencia_externa in (select ref from o)
  ),
  a as (
    select o.ref, o.estado, o.fecha, o.guia, o.bodega_id, o.monto,
      coalesce(sum(m.monto) filter (where m.es_pago), 0) as pagado,
      (count(*) filter (where m.es_pago))::integer as n_pagos,
      max(m.fecha) filter (where m.es_pago) as fecha_pago,
      coalesce(sum(m.monto) filter (where m.es_correccion), 0) as correcciones,
      coalesce(sum(m.monto) filter (where m.tipo = 'ENTRADA'), 0) as entradas,
      coalesce(sum(m.monto) filter (where m.tipo = 'SALIDA'), 0) as salidas,
      coalesce(jsonb_agg(jsonb_build_object('id', m.dropi_id, 'fecha', m.fecha, 'tipo', m.tipo, 'monto', m.monto, 'descripcion', m.descripcion) order by m.fecha, m.dropi_id) filter (where m.dropi_id is not null), '[]'::jsonb) as movs
    from o left join m on m.ref = o.ref
    group by o.ref, o.estado, o.fecha, o.guia, o.bodega_id, o.monto
  ),
  c as (
    select a.*, s.llego_despacho, mo.ganancia_proveedor as ganancia_esperada,
      case
        when a.estado in ('SINIESTRO', 'INCAUTADO') then null
        when a.pagado > 0 and a.correcciones > 0 then 'pagada_y_cobrada'
        when a.correcciones > 0 then 'cobro_sin_pago'
        when a.pagado > 0 and a.estado <> 'ENTREGADO' then 'pagada_sin_entregar'
        when a.estado = 'ENTREGADO' and a.pagado = 0 then 'sin_pago'
        when a.estado = 'ENTREGADO' and a.pagado > 0 and mo.ganancia_proveedor is not null and abs(a.pagado - mo.ganancia_proveedor) > 0.01 then 'pago_distinto'
        when a.estado = 'DEVOLUCION' and s.llego_despacho is null and a.bodega_id is distinct from 280 then 'devolucion_sin_llegada'
        when a.estado in ('ENTREGADO', 'DEVOLUCION', 'DEVOLUCION EN BODEGA') and nullif(btrim(coalesce(a.guia, '')), '') is null then 'sin_guia'
        else null
      end as alerta,
      case
        when a.estado in ('SINIESTRO', 'INCAUTADO') then 'siniestro'
        when a.estado in ('CANCELADO', 'RECHAZADO', 'CANCELADO POR TRANSPORTADORA') then 'no_cuenta'
        when a.estado in ('ENTREGADO', 'DEVOLUCION', 'DEVOLUCION EN BODEGA') then 'terminada'
        else 'en_camino'
      end as clase
    from a
    left join dropi_orden_seguimiento s on s.pais_id = p_pais and s.orden_referencia = a.ref
    left join dropi_orden_montos mo on mo.pais_id = p_pais and mo.orden_referencia = a.ref
  ),
  huerfanos as (
    select c.dropi_id, c.fecha, upper(c.tipo) as tipo, abs(c.monto) as monto, c.descripcion, c.orden_referencia_externa as ref, c.guia
    from historial_cartera c
    where c.pais_id = p_pais and c.plataforma_id = (select id from dropi)
      and c.fecha >= p_desde and c.fecha <= p_hasta
      and (
        (c.orden_referencia_externa is not null and not exists (
          select 1 from ordenes z where z.pais_id = p_pais and z.plataforma_id = (select id from dropi) and z.referencia_externa = c.orden_referencia_externa))
        or (c.orden_referencia_externa is null and upper(c.tipo) = 'SALIDA'
            and upper(c.descripcion) not like 'SALIDA POR PETICION DE RETIRO%'
            and upper(c.descripcion) not like 'RET% ADMIN%PAGO INTERNACIONAL%'
            and upper(c.descripcion) not like 'SALIDA POR TRANSFERENCIA DE WALLET%')
      )
  ),
  sin as (
    select o.referencia_externa as ref, upper(btrim(o.estado)) as estado, o.fecha, o.guia, o.monto, s.reclamo, s.cierre_mes, s.observacion,
      coalesce((select sum(abs(h.monto)) from historial_cartera h where h.pais_id = p_pais and h.plataforma_id = o.plataforma_id and h.orden_referencia_externa = o.referencia_externa and upper(h.descripcion) like 'ENTRADA POR GANANCIA%' and upper(h.tipo) = 'ENTRADA'), 0) as pagado
    from ordenes o
    left join dropi_orden_seguimiento s on s.pais_id = o.pais_id and s.orden_referencia = o.referencia_externa
    where o.pais_id = p_pais and o.plataforma_id = (select id from dropi) and upper(btrim(o.estado)) in ('SINIESTRO', 'INCAUTADO')
  )
  select jsonb_build_object(
    'resumen', jsonb_build_object(
      'terminadas', (select count(*) from c where clase = 'terminada' and alerta is null),
      'en_camino', (select count(*) from c where clase = 'en_camino' and alerta is null),
      'no_cuentan', (select count(*) from c where clase = 'no_cuenta' and alerta is null),
      'alertas', coalesce((select jsonb_object_agg(x.alerta, x.n) from (select alerta, count(*) as n from c where alerta is not null group by alerta) x), '{}'::jsonb)
    ),
    'filas', coalesce((select jsonb_agg(to_jsonb(f)) from (
      select ref, guia, estado, fecha, bodega_id, monto, alerta, pagado, ganancia_esperada, n_pagos, fecha_pago, correcciones, entradas, salidas, llego_despacho, movs
      from c where alerta is not null order by fecha, ref limit 3000) f), '[]'::jsonb),
    'huerfanos', coalesce((select jsonb_agg(to_jsonb(h)) from (select * from huerfanos order by fecha, dropi_id limit 300) h), '[]'::jsonb),
    'huerfanos_total', (select count(*) from huerfanos),
    'siniestros', coalesce((select jsonb_agg(to_jsonb(z)) from (select * from sin order by fecha, ref limit 500) z), '[]'::jsonb)
  );
$$;

revoke execute on function dropi_seguimiento_guias(uuid, date, date) from public, anon, authenticated;
grant execute on function dropi_seguimiento_guias(uuid, date, date) to service_role;
notify pgrst, 'reload schema';

-- Revisión: que la tabla y las columnas existen, que la clave pública no lee los montos ni llama las funciones, y cuántas órdenes de septiembre esperan su detalle.
select
  (select count(*) from information_schema.columns where table_name = 'dropi_orden_lineas' and column_name in ('cantidad_leida', 'precio_proveedor')) as columnas_nuevas_deben_ser_2,
  (select count(*) from pg_trigger where tgname = 'dropi_orden_lineas_cuidar_cantidad') as disparador_debe_ser_1,
  (select count(*) from dropi_orden_montos) as montos_leidos,
  (select count(*) from dropi_ordenes_sin_detalle((select id from paises where codigo = 'PA'), date '2026-09-01', date '2026-09-30', 100000)) as sep_2026_por_leer,
  has_table_privilege('anon', 'dropi_orden_montos', 'select') as anon_lee_montos,
  has_function_privilege('anon', 'dropi_ordenes_sin_detalle(uuid, date, date, integer)', 'execute') as anon_llama_sin_detalle;
