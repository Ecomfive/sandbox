-- Reversa de 1074_pedidos_dropi_septiembre.sql: las funciones vuelven a como estaban (1048, 1065 y 0992), las publicaciones a su producto de antes y los tres
-- siniestros quedan sin decidir. Los nombres corregidos no se devuelven (estaban mal) y el producto compuesto creado se queda en Producto, sin publicación.
update dropi_publicaciones p
set sku_maestro_id = r.sku_maestro_id_antes, unidades_publicacion = coalesce(r.unidades_antes, 1), actualizado_en = now()
from respaldo_dropi_vinculos_1074 r
where r.publicacion_id = p.id;
-- drop table if exists respaldo_dropi_vinculos_1074;

update dropi_orden_seguimiento set reclamo = null, cierre_mes = null, observacion = null, actualizado_en = now()
where orden_referencia in ('525515', '527268', '530201') and observacion like 'Siniestro de septiembre: pasa a octubre%';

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

create or replace function dropi_costos_lineas_mes(p_pais uuid, p_desde date, p_hasta date)
returns table (
  periodo date,
  dropi_producto_id bigint,
  nombre text,
  ordenes integer,
  unidades integer,
  valor_lineas numeric
)
language sql
stable
security invoker
set search_path = public
as $$
  with dropi as (select id from plataformas where nombre = 'Dropi'),
  e as (
    select date_trunc('month', o.fecha)::date as periodo, o.referencia_externa
    from ordenes o
    where o.pais_id = p_pais and o.plataforma_id = (select id from dropi)
      and o.fecha >= date_trunc('month', p_desde)::date
      and o.fecha < (date_trunc('month', p_hasta) + interval '1 month')::date
      and upper(btrim(o.estado)) = 'ENTREGADO'
  )
  select e.periodo,
    l.dropi_producto_id,
    max(l.nombre),
    count(distinct e.referencia_externa)::integer,
    coalesce(sum(l.cantidad), 0)::integer,
    coalesce(sum(coalesce(l.precio, 0) * l.cantidad), 0)
  from e
  left join dropi_orden_lineas l on l.pais_id = p_pais and l.orden_referencia = e.referencia_externa
  group by e.periodo, l.dropi_producto_id
  order by e.periodo, l.dropi_producto_id;
$$;

create or replace function fin_costo_hoja_en(p_sku uuid, p_fecha date, p_nivel integer default 0)
returns numeric
language plpgsql
stable
set search_path = public
as $$
declare
  f date := coalesce(p_fecha, (now() at time zone 'America/Panama')::date);
  v numeric;
  faltan integer;
  padre uuid;
begin
  if p_sku is null or p_nivel > 2 then return null; end if;
  select l.costo_total into v
  from fin_costos_lotes l
  where l.en_hoja_costos and l.sku_maestro_id = p_sku
  order by (l.fecha_llegada is not null and l.fecha_llegada <= f) desc,
           case when l.fecha_llegada <= f then l.fecha_llegada end desc nulls last,
           l.fecha_llegada asc nulls last,
           l.creado_en desc
  limit 1;
  if v is not null then return v; end if;

  -- Pack o combo: la suma de sus componentes (si a uno le falta el costo, el pack queda sin costo).
  if exists (select 1 from sku_maestro_componentes where combo_id = p_sku) then
    select sum(c.cantidad * fin_costo_hoja_en(c.componente_id, f, p_nivel + 1)),
           count(*) filter (where fin_costo_hoja_en(c.componente_id, f, p_nivel + 1) is null)
      into v, faltan
    from sku_maestro_componentes c where c.combo_id = p_sku;
    return case when faltan = 0 then round(v, 6) end;
  end if;

  -- Variante sin compras propias: la de su producto principal.
  select s.padre_id into padre from skus_maestros s where s.id = p_sku;
  if padre is not null then return fin_costo_hoja_en(padre, f, p_nivel + 1); end if;
  return null;
end;
$$;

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

notify pgrst, 'reload schema';
