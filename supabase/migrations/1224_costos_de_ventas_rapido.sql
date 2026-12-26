-- Costo de las ventas más rápido (26 dic 2026). Planificación, Rentabilidad y Ventas por tienda se cortaban: la base corta a los 8 segundos y el costo se buscaba línea por
-- línea (88.000 líneas). Dos causas: (1) una línea sin producto vinculado recorría todo el catálogo, porque el código en mayúsculas no tenía índice; (2) el mismo producto se
-- buscaba miles de veces. Ahora hay índice y el costo se busca una vez por producto y tramo entre llegadas de compras (dentro de un tramo no puede cambiar).
-- La regla del costo NO cambia: la siguen decidiendo `fin_producto_de_linea` y `fin_costo_hoja_en`. No toca ningún dato. Se puede correr dos veces.
-- `ven_lineas_costo` se queda para leer UN pedido; para sumar muchos se lee `ven_lineas_costo_todas` (mismas columnas).
-- Reversa: supabase/rollbacks/1224_rollback.sql

create index if not exists skus_maestros_codigo_mayusculas on skus_maestros (upper(btrim(codigo)));

create or replace function fin_costos_hoja_de_lineas(p_desde date default null, p_hasta date default null, p_unidades uuid[] default null)
returns table (orden_id uuid, linea integer, costo numeric)
language sql
stable
rows 50000
set search_path = public
-- Postgres cree que vienen pocas filas y elige bucles anidados; con decenas de miles, las uniones por hash son mucho más rápidas (igual que en fin_ue_lineas).
set enable_nestloop = off
as $$
with l0 as materialized (
  select l.orden_id, l.linea, l.sku_maestro_id, l.sku, coalesce(o.fecha, (now() at time zone 'America/Panama')::date) as fecha
  from ven_orden_lineas l
  join ven_ordenes o on o.id = l.orden_id
  where not l.es_servicio
    and (p_desde is null or o.periodo >= p_desde)
    and (p_hasta is null or o.periodo <= p_hasta)
    and (p_unidades is null or o.unidad_id = any (p_unidades))
),
-- Las líneas sin producto vinculado se buscan por su SKU, una vez por texto.
textos as materialized (
  select d.sku, fin_producto_de_linea(null, d.sku) as pid
  from (select distinct sku from l0 where sku_maestro_id is null and sku is not null) d
),
llegadas as materialized (
  select distinct fecha_llegada from fin_costos_lotes where en_hoja_costos and fecha_llegada is not null
),
-- El tramo de un día: la última llegada en o antes de él.
dias as materialized (
  select d.fecha, coalesce((select max(g.fecha_llegada) from llegadas g where g.fecha_llegada <= d.fecha), '-infinity'::date) as tramo
  from (select distinct fecha from l0) d
),
l as materialized (
  select l0.orden_id, l0.linea, l0.fecha, d.tramo, coalesce(l0.sku_maestro_id, t.pid) as pid
  from l0
  join dias d on d.fecha = l0.fecha
  left join textos t on l0.sku_maestro_id is null and t.sku = l0.sku
),
costos as materialized (
  select p.pid, p.tramo, fin_costo_hoja_en(p.pid, p.fecha) as costo
  from (select l.pid, l.tramo, min(l.fecha) as fecha from l where l.pid is not null group by l.pid, l.tramo) p
)
select l.orden_id, l.linea, c.costo
from l
join costos c on c.pid = l.pid and c.tramo = l.tramo
where c.costo is not null
$$;
revoke all on function fin_costos_hoja_de_lineas(date, date, uuid[]) from public, anon, authenticated;
grant execute on function fin_costos_hoja_de_lineas(date, date, uuid[]) to service_role;
comment on function fin_costos_hoja_de_lineas(date, date, uuid[]) is 'Costo de la hoja (Costos de producto) de muchas líneas de pedido a la vez; misma regla que fin_costo_hoja_en (1224).';

-- Mismas columnas y misma regla que `ven_lineas_costo`, para leer muchas líneas de una vez.
create or replace view ven_lineas_costo_todas
with (security_invoker = true) as
with cv as materialized (
  select producto_clave, costo_vigente from fin_costo_vigente
)
select
  l.orden_id,
  o.periodo,
  o.unidad_id,
  o.estado_entrega,
  l.linea,
  l.producto,
  l.producto_clave,
  l.cantidad,
  l.es_servicio,
  l.costo_excel,
  coalesce(cm.producto_clave, cd.producto_clave) as costo_clave,
  coalesce(h.costo, cm.costo_vigente, cd.costo_vigente)::numeric(14, 6) as costo_unitario,
  case
    when l.es_servicio then 0
    when coalesce(h.costo, cm.costo_vigente, cd.costo_vigente) is not null then round(l.cantidad * coalesce(h.costo, cm.costo_vigente, cd.costo_vigente), 2)
    else l.costo_excel
  end as costo,
  case
    when l.es_servicio then 'servicio'
    when coalesce(h.costo, cm.costo_vigente, cd.costo_vigente) is not null then 'costo_vigente'
    when l.costo_excel is not null then 'excel'
    else 'sin_costo'
  end as costo_fuente,
  h.costo::numeric(14, 6) as costo_hoja
from ven_orden_lineas l
join ven_ordenes o on o.id = l.orden_id
left join fin_costos_hoja_de_lineas() h on h.orden_id = l.orden_id and h.linea = l.linea
left join ven_productos_mapeo m on m.producto_clave = l.producto_clave
left join cv cm on cm.producto_clave = m.costo_clave
left join cv cd on cd.producto_clave = l.producto_clave;
revoke all on ven_lineas_costo_todas from public, anon, authenticated;
grant select on ven_lineas_costo_todas to service_role;
comment on view ven_lineas_costo_todas is 'Como ven_lineas_costo, para sumar muchas líneas a la vez (1224). Para un solo pedido, ven_lineas_costo.';

-- Los que suman muchas líneas pasan a leerla. Se cambia la definición viva, para no pisar lo que haya puesto otra migración.
do $$
declare
  d text;
  n text;
  v_busca constant text := 'left join lateral \(select fin_costo_hoja_en\(fin_producto_de_linea\(vl\.sku_maestro_id, vl\.sku\), o\.fecha\) as costo\) h on true';
begin
  d := pg_get_functiondef('fin_ue_lineas(date,date,uuid[])'::regprocedure);
  if d !~ 'fin_costos_hoja_de_lineas' then
    n := regexp_replace(d, v_busca, 'left join hoja h on h.orden_id = vl.orden_id and h.linea = vl.linea');
    n := regexp_replace(n, '\mcv as materialized \(', E'hoja as materialized (\n  select * from fin_costos_hoja_de_lineas(date_trunc(''month'', p_desde)::date, p_hasta, p_unidades)\n),\ncv as materialized (');
    if n ~ v_busca or n !~ 'left join hoja h' or n !~ 'fin_costos_hoja_de_lineas' then raise exception 'fin_ue_lineas no es la esperada: no se cambió nada.'; end if;
    execute n;
  end if;

  d := pg_get_functiondef('fin_costos_desde_ordenes()'::regprocedure);
  if d !~ '\mven_lineas_costo_todas\M' then
    n := regexp_replace(d, '\mven_lineas_costo\M', 'ven_lineas_costo_todas', 'g');
    if n = d then raise exception 'fin_costos_desde_ordenes no es la esperada: no se cambió nada.'; end if;
    execute n;
  end if;

  d := pg_get_viewdef('ven_resumen_mensual'::regclass);
  if d !~ '\mven_lineas_costo_todas\M' then
    n := regexp_replace(d, '\mven_lineas_costo\M', 'ven_lineas_costo_todas', 'g');
    if n = d then raise exception 'ven_resumen_mensual no es la esperada: no se cambió nada.'; end if;
    execute 'create or replace view ven_resumen_mensual with (security_invoker = true) as ' || n;
  end if;
end $$;

notify pgrst, 'reload schema';

-- Revisión: debe salir quedo = true.
select
  to_regclass('skus_maestros_codigo_mayusculas') is not null
  and pg_get_functiondef('fin_ue_lineas(date,date,uuid[])'::regprocedure) ~ 'fin_costos_hoja_de_lineas'
  and pg_get_functiondef('fin_costos_desde_ordenes()'::regprocedure) ~ 'ven_lineas_costo_todas'
  and pg_get_viewdef('ven_resumen_mensual'::regclass) ~ 'ven_lineas_costo_todas'
  and pg_get_viewdef('ven_resumen_mensual'::regclass) ~ 'ven_ordenes_usd'
  and not has_function_privilege('anon', 'fin_costos_hoja_de_lineas(date,date,uuid[])', 'execute') as quedo;
