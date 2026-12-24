-- 1212 · Pedidos Dropi (Panamá): la devolución llegó cuando Dropi la tiene «Dev Confirmada por Bodega» (24 dic 2026, pedido de María José).
--
-- Hasta ahora «Llegó a bodega» salía de estar en estado DEVOLUCION, pero ese estado lo pone la transportadora. Lo que confirma que llegó es la etiqueta
-- que Dropi agrega cuando despacho la escanea; la extensión 0.15.4 la lee en cada pedido.
--   1. `ordenes.devolucion_confirmada` (true/false; null = todavía sin leer) y `devolucion_confirmada_en`: cuándo el sistema la vio pasar a confirmada.
--      Dropi no da la fecha del escaneo, así que las que ya estaban confirmadas en la primera lectura quedan sin fecha.
--   2. Una lectura sin ese dato nunca borra lo guardado.
--   3. Seguimiento de guías: alerta nueva «devolucion_por_confirmar» (estado DEVOLUCION y etiqueta en false; la B280 no cuenta) y las devoluciones
--      repartidas en confirmadas, por confirmar, sin leer, en camino y las que regresan a Dropi.
-- No cambia ningún dato existente. Después de correrla: actualizar la extensión y «Traer historial completo» de Panamá una vez.
-- Se puede correr dos veces. Reversa: supabase/rollbacks/1212_rollback.sql

alter table ordenes add column if not exists devolucion_confirmada boolean;
alter table ordenes add column if not exists devolucion_confirmada_en timestamptz;
comment on column ordenes.devolucion_confirmada is 'Dropi Panamá: tiene la etiqueta «Dev Confirmada por Bodega» (managed_devolution_app). null = todavía no se ha leído.';
comment on column ordenes.devolucion_confirmada_en is 'Cuándo el sistema vio la devolución pasar a confirmada. null si ya lo estaba en la primera lectura (Dropi no da la fecha del escaneo).';

create or replace function ordenes_cuidar_devolucion_confirmada() returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.devolucion_confirmada is null then
    -- La lectura no trajo el dato: se queda lo que había.
    new.devolucion_confirmada := old.devolucion_confirmada;
    new.devolucion_confirmada_en := old.devolucion_confirmada_en;
  elsif new.devolucion_confirmada and old.devolucion_confirmada = false then
    new.devolucion_confirmada_en := now();
  elsif new.devolucion_confirmada then
    new.devolucion_confirmada_en := old.devolucion_confirmada_en;
  else
    new.devolucion_confirmada_en := null;
  end if;
  return new;
end;
$$;
drop trigger if exists ordenes_devolucion_confirmada on ordenes;
create trigger ordenes_devolucion_confirmada before update of devolucion_confirmada on ordenes
  for each row execute function ordenes_cuidar_devolucion_confirmada();

create or replace function dropi_seguimiento_guias(p_pais uuid, p_desde date, p_hasta date)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with dropi as (select id from plataformas where nombre = 'Dropi'),
  o as (
    select x.referencia_externa as ref, upper(btrim(x.estado)) as estado, x.fecha, x.guia, x.bodega_id, x.monto, x.devolucion_confirmada as confirmada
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
    select o.ref, o.estado, o.fecha, o.guia, o.bodega_id, o.monto, o.confirmada,
      coalesce(sum(m.monto) filter (where m.es_pago), 0) as pagado,
      (count(*) filter (where m.es_pago))::integer as n_pagos,
      max(m.fecha) filter (where m.es_pago) as fecha_pago,
      coalesce(sum(m.monto) filter (where m.es_correccion), 0) as correcciones,
      coalesce(sum(m.monto) filter (where m.tipo = 'ENTRADA'), 0) as entradas,
      coalesce(sum(m.monto) filter (where m.tipo = 'SALIDA'), 0) as salidas,
      coalesce(jsonb_agg(jsonb_build_object('id', m.dropi_id, 'fecha', m.fecha, 'tipo', m.tipo, 'monto', m.monto, 'descripcion', m.descripcion) order by m.fecha, m.dropi_id) filter (where m.dropi_id is not null), '[]'::jsonb) as movs
    from o left join m on m.ref = o.ref
    group by o.ref, o.estado, o.fecha, o.guia, o.bodega_id, o.monto, o.confirmada
  ),
  c as (
    select a.*, s.llego_despacho, mo.ganancia_proveedor as ganancia_esperada,
      case
        when a.estado in ('SINIESTRO', 'INCAUTADO') then null
        -- «Devolución» sin la etiqueta «Dev Confirmada por Bodega» (1212). null = todavía sin leer: no es alerta. Va antes que las de dinero:
        -- cada guía muestra una sola alerta y María José pidió verlas todas; al confirmarse, la de dinero (si la hay) vuelve a salir.
        when a.estado = 'DEVOLUCION' and a.confirmada = false and a.bodega_id is distinct from 280 then 'devolucion_por_confirmar'
        when a.pagado > 0 and a.correcciones > 0 then 'pagada_y_cobrada'
        when a.correcciones > 0 then 'cobro_sin_pago'
        when a.pagado > 0 and a.estado <> 'ENTREGADO' then 'pagada_sin_entregar'
        when a.estado = 'ENTREGADO' and a.pagado = 0 then 'sin_pago'
        when a.estado = 'ENTREGADO' and a.pagado > 0 and mo.ganancia_proveedor is not null and abs(a.pagado - mo.ganancia_proveedor) > 0.01 then 'pago_distinto'
        when a.estado like '%DEVOLUCION%' and a.estado <> 'DEVOLUCION' and a.confirmada is not true and a.bodega_id is distinct from 280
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
      'alertas', coalesce((select jsonb_object_agg(x.alerta, x.n) from (select alerta, count(*) as n from c where alerta is not null group by alerta) x), '{}'::jsonb),
      -- Todas las devoluciones del período, aunque tengan otra alerta (por ejemplo «pagada y luego cobrada»).
      'devoluciones', (select jsonb_build_object(
        'confirmadas', count(*) filter (where bodega_id is distinct from 280 and confirmada),
        'por_confirmar', count(*) filter (where bodega_id is distinct from 280 and estado = 'DEVOLUCION' and confirmada = false),
        'sin_leer', count(*) filter (where bodega_id is distinct from 280 and estado = 'DEVOLUCION' and confirmada is null),
        'en_camino', count(*) filter (where bodega_id is distinct from 280 and estado <> 'DEVOLUCION' and confirmada is not true),
        'a_dropi', count(*) filter (where bodega_id = 280)
      ) from c where estado like '%DEVOLUCI%')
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

-- Revisión: las tres primeras deben decir «true» y la última «false». `devoluciones_septiembre` sale con todo en «sin_leer» hasta la primera lectura.
select
  (select count(*) = 2 from information_schema.columns where table_schema = 'public' and table_name = 'ordenes' and column_name in ('devolucion_confirmada', 'devolucion_confirmada_en')) as columnas_ok,
  (select count(*) = 1 from pg_trigger where tgname = 'ordenes_devolucion_confirmada' and tgrelid = 'ordenes'::regclass) as cuidado_ok,
  (select prosrc like '%devolucion_por_confirmar%' from pg_proc where proname = 'dropi_seguimiento_guias') as alerta_ok,
  (dropi_seguimiento_guias((select id from paises where codigo = 'PA'), date '2026-09-01', date '2026-09-30')->'resumen'->'devoluciones') as devoluciones_septiembre,
  has_function_privilege('anon', 'dropi_seguimiento_guias(uuid, date, date)', 'execute') as anon_puede_debe_ser_false;
