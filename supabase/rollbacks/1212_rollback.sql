-- Reversa de 1212: vuelve el Seguimiento de guías de la 1074 y quita la etiqueta de devolución confirmada (se puede volver a leer de Dropi).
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
        when a.estado like '%DEVOLUCION%' and a.estado <> 'DEVOLUCION' and a.bodega_id is distinct from 280
          and a.fecha < (now() at time zone 'America/Panama')::date - 30 then 'devolucion_sin_llegada'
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
drop trigger if exists ordenes_devolucion_confirmada on ordenes;
drop function if exists ordenes_cuidar_devolucion_confirmada();
alter table ordenes drop column if exists devolucion_confirmada_en;
alter table ordenes drop column if exists devolucion_confirmada;
notify pgrst, 'reload schema';
