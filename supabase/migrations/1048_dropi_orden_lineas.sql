-- Pedidos Dropi › Costos (19 dic 2026, pedido de Hernán): que cada orden de Dropi tome su costo de producto.
-- El «PRODUCTO ID» de cada orden de Dropi es el «ID» de la publicación en Gestión de IDs Dropi (`dropi_publicaciones.dropi_id`), y esa
-- publicación ya está unida a su producto de Producto (`sku_maestro_id`). Hasta hoy `ordenes` guardaba solo el primer producto de cada
-- pedido y con un identificador propio (el SKU de Dropi o «dropi-ID»), que no sirve para llegar a la publicación: por eso la columna
-- «Costo producto» salía «—». Aquí se guarda cada línea del pedido con su ID de Dropi.
--
-- 1. `dropi_orden_lineas`: una fila por producto de cada orden (ID de Dropi, variación, nombre, cantidad y precio). Desde ahora la llena
--    el cargador de pedidos (`ingerirPedidos`); aquí se completa con la copia en bruto que ya está guardada (`staging_ordenes_dropi`,
--    la más reciente de cada pedido: hoy desde el 10 sep 2026). Los pedidos más viejos quedan sin líneas hasta una lectura de Dropi
--    más larga (Actualizar Dropi con 120 días): la pantalla «Costos del mes» los cuenta aparte como «sin detalle de productos».
-- 2. `dropi_costos_lineas_mes(país, desde, hasta)`: por mes y producto de Dropi, las órdenes ENTREGADAS, sus unidades y el valor de sus
--    líneas. La página le pone el costo (hoja de Costos de producto, última compra llegada en el mes de la orden o antes).
--    Solo lee; solo la ejecuta el servidor.
-- 3. El módulo `pedidos-dropi-costos` de la pestaña «Costos del mes», con el permiso de quien ya ve Costos de producto y el Resumen.
-- Solo el servidor (clave de servicio) toca los datos: RLS sin políticas. Se puede correr dos veces.
-- Reversa: supabase/rollbacks/1048_rollback.sql.

create table if not exists dropi_orden_lineas (
  pais_id uuid not null references paises(id),
  orden_referencia text not null,
  linea integer not null,
  -- El ID del producto en Dropi (`product_id`): el mismo número que `dropi_publicaciones.dropi_id`.
  dropi_producto_id bigint,
  variacion_id bigint,
  nombre text,
  sku_dropi text,
  cantidad integer not null default 1 check (cantidad > 0),
  -- El precio de venta del producto en Dropi (para «Envío prioritario», cuyo costo es el valor de su línea).
  precio numeric(12, 2),
  actualizado_en timestamptz not null default now(),
  primary key (pais_id, orden_referencia, linea)
);

create index if not exists dropi_orden_lineas_producto_idx on dropi_orden_lineas (pais_id, dropi_producto_id);

alter table dropi_orden_lineas enable row level security;

comment on table dropi_orden_lineas is 'Cada producto de cada orden de Dropi (1048). dropi_producto_id = ID de la publicación en Gestión de IDs Dropi.';

-- Lo que ya está en la copia en bruto: la más reciente de cada pedido.
insert into dropi_orden_lineas (pais_id, orden_referencia, linea, dropi_producto_id, variacion_id, nombre, sku_dropi, cantidad, precio)
select
  u.pais_id,
  u.orden_ref,
  d.n::integer,
  case when coalesce(d.det->>'product_id', d.det->'product'->>'id') ~ '^[0-9]+$' then coalesce(d.det->>'product_id', d.det->'product'->>'id')::bigint end,
  case when d.det->>'variation_id' ~ '^[0-9]+$' then (d.det->>'variation_id')::bigint end,
  left(d.det->'product'->>'name', 300),
  left(d.det->'product'->>'sku', 300),
  case when d.det->>'quantity' ~ '^[1-9][0-9]{0,5}$' then (d.det->>'quantity')::integer else 1 end,
  case when d.det->'product'->>'sale_price' ~ '^[0-9]{1,9}(\.[0-9]+)?$' then round((d.det->'product'->>'sale_price')::numeric, 2) end
from (
  select distinct on (s.cuenta_extraccion_id, s.payload->>'id')
    ce.pais_id, s.payload->>'id' as orden_ref, s.payload
  from staging_ordenes_dropi s
  join cuentas_extraccion ce on ce.id = s.cuenta_extraccion_id
  where jsonb_typeof(s.payload->'orderdetails') = 'array' and s.payload->>'id' is not null
  order by s.cuenta_extraccion_id, s.payload->>'id', s.id desc
) u
cross join lateral jsonb_array_elements(u.payload->'orderdetails') with ordinality as d(det, n)
on conflict (pais_id, orden_referencia, linea) do nothing;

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

revoke execute on function dropi_costos_lineas_mes(uuid, date, date) from public, anon, authenticated;
grant execute on function dropi_costos_lineas_mes(uuid, date, date) to service_role;

-- 3. El módulo de la pestaña «Costos del mes» (`pedidos-dropi-costos`): para quien ya abre Costos de producto y el Resumen de Dropi,
--    con el mismo nivel (lectura o edición) que tiene en Costos de producto. Por rol y por persona.
insert into permisos_rol (rol_id, modulo, solo_lectura)
select pr.rol_id, 'pedidos-dropi-costos', pr.solo_lectura
from permisos_rol pr
where pr.modulo = 'costos-mercancia'
  and exists (select 1 from permisos_rol r2 where r2.rol_id = pr.rol_id and r2.modulo = 'pedidos-dropi-resumen')
on conflict (rol_id, modulo) do nothing;

insert into permisos_persona (perfil_id, modulo, nivel)
select pp.perfil_id, 'pedidos-dropi-costos', pp.nivel
from permisos_persona pp
where pp.modulo = 'costos-mercancia' and pp.nivel in ('lectura', 'edicion')
  and exists (select 1 from permisos_persona p2 where p2.perfil_id = pp.perfil_id and p2.modulo = 'pedidos-dropi-resumen' and p2.nivel in ('lectura', 'edicion'))
on conflict (perfil_id, modulo) do nothing;

notify pgrst, 'reload schema';

-- Revisión (solo lee): tabla = 1, funcion = 1, anon_puede = false y lineas > 0 (los pedidos desde el 10 sep 2026).
select
  (select count(*) from information_schema.tables where table_name = 'dropi_orden_lineas') as tabla,
  (select count(*) from pg_proc where proname = 'dropi_costos_lineas_mes') as funcion,
  has_function_privilege('anon', 'dropi_costos_lineas_mes(uuid,date,date)', 'execute')::text as anon_puede,
  (select count(*) from dropi_orden_lineas) as lineas,
  (select count(distinct orden_referencia) from dropi_orden_lineas) as ordenes_con_lineas,
  (select count(*) from permisos_rol where modulo = 'pedidos-dropi-costos') as roles_con_costos,
  (select count(*) from permisos_persona where modulo = 'pedidos-dropi-costos') as personas_con_costos;
