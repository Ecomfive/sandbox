-- Pedidos Dropi (Panamá): lo que encontró María José al revisar septiembre de 2026 orden por orden (22 dic 2026).
--   1. Nombres cruzados en las órdenes de varios productos: el detalle de Dropi da los productos en otro orden que el listado y el nombre se quedaba en la línea de otro.
--      Aquí se corrigen los guardados (el nombre de cada ID, de la copia en bruto del pedido); el código nuevo los une por ID. `dropi_costos_lineas_mes` usa el nombre más
--      repetido de cada ID (con el mayor alfabético, una sola orden cruzada llamó «ENVÍO PRIORITARIO» a las 355 Carillas de septiembre y las costeó como envío).
--   2. Una línea leída conserva su cantidad solo si sigue siendo el mismo producto (`dropi_orden_lineas_cuidar_cantidad`).
--   3. Costo de un producto con variantes: `fin_costo_hoja_en` toma la última compra de sus variantes si el principal no tiene compras propias (igual que `costoEn`).
--   4. Vínculos en Gestión de IDs: 9494 → #144 (2 unidades), 8715 → #84, 8435 → #165 y 8985 → el producto compuesto Truly Soft Serve (#185) + Truly Jelly Booster (#180), que se
--      crea aquí. La 8171 se queda en el #47: es el principal de las variantes #1482 y #1483 que dijo María José, y con el punto 3 toma su costo ($8.74).
--   5. Devoluciones: la llegada a bodega la dice Dropi (despacho la escanea y queda en DEVOLUCION). La alerta «no llegó a bodega» pasa a las que llevan más de 30 días en camino.
--   6. Los 3 siniestros de septiembre pasan al cierre de octubre como reclamo abierto.
-- Se puede correr dos veces. Reversa: supabase/rollbacks/1074_rollback.sql.

-- 1) y 2) Nombres por ID y cantidades.
create or replace function dropi_orden_lineas_cuidar_cantidad() returns trigger
language plpgsql
as $$
begin
  -- Una línea con la cantidad ya leída: la lectura diaria (que manda 1) no la cambia, siempre que siga siendo el mismo producto (1074).
  if old.cantidad_leida and new.cantidad_leida is not distinct from old.cantidad_leida
     and new.dropi_producto_id is not distinct from old.dropi_producto_id then
    new.cantidad := old.cantidad;
    new.precio_proveedor := old.precio_proveedor;
  end if;
  return new;
end;
$$;

with leidas as (
  select l.pais_id, l.orden_referencia
  from dropi_orden_lineas l
  where l.cantidad_leida
  group by l.pais_id, l.orden_referencia
  having count(*) > 1
),
det as (
  select distinct on (ce.pais_id, s.payload->>'id', d.det->>'product_id', coalesce(d.det->>'variation_id', ''))
    ce.pais_id, s.payload->>'id' as ref, (d.det->>'product_id')::bigint as producto, d.det->>'variation_id' as variacion,
    left(d.det->'product'->>'name', 300) as nombre, left(d.det->'product'->>'sku', 300) as sku,
    case when d.det->'product'->>'sale_price' ~ '^[0-9]{1,9}(\.[0-9]+)?$' then round((d.det->'product'->>'sale_price')::numeric, 2) end as precio
  from staging_ordenes_dropi s
  join cuentas_extraccion ce on ce.id = s.cuenta_extraccion_id
  join leidas x on x.pais_id = ce.pais_id and x.orden_referencia = s.payload->>'id'
  cross join lateral jsonb_array_elements(case when jsonb_typeof(s.payload->'orderdetails') = 'array' then s.payload->'orderdetails' else '[]'::jsonb end) as d(det)
  where d.det->>'product_id' ~ '^[0-9]{1,15}$'
  order by ce.pais_id, s.payload->>'id', d.det->>'product_id', coalesce(d.det->>'variation_id', ''), s.id desc
)
update dropi_orden_lineas l
set nombre = det.nombre, sku_dropi = det.sku, precio = det.precio
from det
where l.pais_id = det.pais_id and l.orden_referencia = det.ref and l.dropi_producto_id = det.producto
  and l.variacion_id::text is not distinct from nullif(det.variacion, '')
  and det.nombre is not null and l.nombre is distinct from det.nombre;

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
    -- El nombre más repetido de ese ID: una sola orden con el nombre cruzado no le cambia el nombre al producto.
    mode() within group (order by l.nombre),
    count(distinct e.referencia_externa)::integer,
    coalesce(sum(l.cantidad), 0)::integer,
    coalesce(sum(coalesce(l.precio, 0) * l.cantidad), 0)
  from e
  left join dropi_orden_lineas l on l.pais_id = p_pais and l.orden_referencia = e.referencia_externa
  group by e.periodo, l.dropi_producto_id
  order by e.periodo, l.dropi_producto_id;
$$;
revoke execute on function dropi_costos_lineas_mes(uuid, date, date) from public, anon, authenticated;
grant execute on function dropi_costos_lineas_mes(uuid, date, date) to service_role;

-- 3) El costo de un producto con variantes.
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

  -- Principal sin compras propias: la última compra de sus variantes (1074).
  select l.costo_total into v
  from fin_costos_lotes l join skus_maestros h on h.id = l.sku_maestro_id
  where l.en_hoja_costos and h.padre_id = p_sku
  order by (l.fecha_llegada is not null and l.fecha_llegada <= f) desc,
           case when l.fecha_llegada <= f then l.fecha_llegada end desc nulls last,
           l.fecha_llegada asc nulls last,
           l.creado_en desc
  limit 1;
  if v is not null then return v; end if;

  -- Variante sin compras propias: la de su producto principal, si es de él (nunca la de otra variante).
  select s.padre_id into padre from skus_maestros s where s.id = p_sku;
  if padre is not null and (
    exists (select 1 from fin_costos_lotes l where l.en_hoja_costos and l.sku_maestro_id = padre)
    or exists (select 1 from sku_maestro_componentes c where c.combo_id = padre)
  ) then return fin_costo_hoja_en(padre, f, p_nivel + 1); end if;
  return null;
end;
$$;
-- fin de fin_costo_hoja_en (conserva los permisos de la 0992)

-- 4) Vínculos, con respaldo para la reversa.
create table if not exists respaldo_dropi_vinculos_1074 (
  publicacion_id uuid primary key,
  dropi_id text not null,
  sku_maestro_id_antes uuid,
  unidades_antes integer,
  guardado_en timestamptz not null default now()
);
alter table respaldo_dropi_vinculos_1074 enable row level security;
revoke all on respaldo_dropi_vinculos_1074 from anon, authenticated;
grant all on respaldo_dropi_vinculos_1074 to service_role;

do $$
declare
  v_pais uuid := (select id from paises where codigo = 'PA');
  v_combo uuid;
  r record;
begin
  if (select count(*) from skus_maestros where (numero, codigo) in ((144, 'PURIFYNG/GEL/EXFOLIANTE'), (84, 'FINO/HAIR/MASK'), (165, 'SHILAJIT/ULTRA/VERDE'), (185, 'TONICO/DEPILACION/TRULY/SOFT/SERVE'), (180, 'TRULY/JELLY/BOOSTER'))) <> 5 then
    raise exception 'Alguno de los productos #144, #84, #165, #185 o #180 no es el esperado: no se cambió nada.';
  end if;

  -- El compuesto de la 8985 (una vez), con la foto de su publicación.
  select id into v_combo from skus_maestros where codigo = 'COMBO/TRULY/SOFT/SERVE/JELLY';
  if v_combo is null then
    insert into skus_maestros (codigo, nombre, tipo, clase, estado, foto_url)
    values ('COMBO/TRULY/SOFT/SERVE/JELLY', 'Combo Truly Soft Serve + Truly Jelly Booster', 'combo', 'fisico', 'aprobado',
            (select foto_url from dropi_publicaciones where pais_id = v_pais and dropi_id = '8985' limit 1))
    returning id into v_combo;
    insert into sku_maestro_componentes (combo_id, componente_id, cantidad)
    select v_combo, id, 1 from skus_maestros where numero in (185, 180);
    perform wms_asignar_codigo_barras_interno(v_combo);
    insert into historial_auditoria (usuario_nombre, accion, entidad, entidad_id, detalle)
    values ('Migración 1074', 'crear_producto', 'skus_maestros', v_combo::text, 'Compuesto creado: 1 × #185 + 1 × #180 (pedido de María José, 22 dic 2026)');
  end if;

  -- Cada publicación solo si sigue con el producto que tenía al revisarla: si alguien ya la cambió, se respeta.
  for r in
    select p.id, p.dropi_id, p.sku_maestro_id, p.unidades_publicacion, a.numero as numero_antes, n.id as nuevo, n.numero as numero_nuevo, v.unidades
    from (values ('9494', 88, 144, 2), ('8715', 1291, 84, 1), ('8435', null, 165, 1), ('8985', null, null, 1)) as v(dropi_id, antes, despues, unidades)
    join dropi_publicaciones p on p.pais_id = v_pais and p.dropi_id = v.dropi_id
    left join skus_maestros a on a.id = p.sku_maestro_id
    join skus_maestros n on (v.despues is not null and n.numero = v.despues) or (v.despues is null and n.id = v_combo)
    where a.numero is not distinct from v.antes
  loop
    insert into respaldo_dropi_vinculos_1074 (publicacion_id, dropi_id, sku_maestro_id_antes, unidades_antes)
    values (r.id, r.dropi_id, r.sku_maestro_id, r.unidades_publicacion) on conflict (publicacion_id) do nothing;
    update dropi_publicaciones set sku_maestro_id = r.nuevo, unidades_publicacion = r.unidades, actualizado_en = now() where id = r.id;
    insert into historial_auditoria (usuario_nombre, accion, entidad, entidad_id, detalle)
    values ('Migración 1074', 'editar_publicacion_dropi', 'dropi_publicaciones', r.id::text,
            format('ID %s: de %s a #%s, %s u. por publicación (revisión de septiembre de María José)', r.dropi_id, coalesce('#' || r.numero_antes, 'sin producto'), r.numero_nuevo, r.unidades));
  end loop;

  -- 6) Los siniestros de septiembre, a octubre como reclamo abierto (solo los que nadie ha decidido).
  insert into dropi_orden_seguimiento (pais_id, orden_referencia, reclamo, cierre_mes, observacion)
  select v_pais, o.referencia_externa, 'por_reclamar', date '2026-10-01', 'Siniestro de septiembre: pasa a octubre como reclamo abierto (María José, 22 dic 2026).'
  from ordenes o
  where o.pais_id = v_pais and o.plataforma_id = (select id from plataformas where nombre = 'Dropi')
    and o.referencia_externa in ('525515', '527268', '530201') and upper(btrim(o.estado)) in ('SINIESTRO', 'INCAUTADO')
  on conflict (pais_id, orden_referencia) do update
    set reclamo = coalesce(dropi_orden_seguimiento.reclamo, excluded.reclamo), cierre_mes = excluded.cierre_mes,
        observacion = coalesce(dropi_orden_seguimiento.observacion, excluded.observacion), actualizado_en = now()
    where dropi_orden_seguimiento.cierre_mes is null;
end;
$$;

-- 5) La alerta de devoluciones.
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
notify pgrst, 'reload schema';

-- Revisión: todo debe decir lo que pone su nombre.
with pa as (select id from paises where codigo = 'PA'),
sep as (select * from dropi_costos_lineas_mes((select id from pa), date '2026-09-01', date '2026-09-30'))
select
  (select nombre from sep where dropi_producto_id = 8295) as nombre_8295_debe_ser_carillas,
  (select nombre from sep where dropi_producto_id = 8980) as nombre_8980_debe_ser_multicollagen,
  (select string_agg(p.dropi_id || ' → #' || s.numero || ' × ' || p.unidades_publicacion, ', ' order by p.dropi_id) from dropi_publicaciones p join skus_maestros s on s.id = p.sku_maestro_id
    where p.pais_id = (select id from pa) and p.dropi_id in ('9494', '8715', '8435', '8985')) as vinculos_deben_ser_4,
  (select fin_costo_hoja_en(id, date '2026-09-30') from skus_maestros where codigo = 'COMBO/TRULY/SOFT/SERVE/JELLY') as combo_debe_ser_5_52,
  (select string_agg('#' || numero || ' ' || coalesce(fin_costo_hoja_en(id, date '2026-09-30')::text, 'sin costo'), ', ' order by numero) from skus_maestros where numero in (47, 150, 1470)) as principales_con_costo,
  (select count(*) from dropi_orden_seguimiento where pais_id = (select id from pa) and cierre_mes = date '2026-10-01' and orden_referencia in ('525515', '527268', '530201')) as siniestros_a_octubre_deben_ser_3,
  (dropi_seguimiento_guias((select id from pa), date '2026-09-01', date '2026-09-30')->'resumen'->'alertas') as alertas_de_septiembre,
  has_function_privilege('anon', 'dropi_seguimiento_guias(uuid, date, date)', 'execute') as anon_puede_debe_ser_false;
