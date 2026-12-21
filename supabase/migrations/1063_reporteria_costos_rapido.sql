-- Reportería de pedidos más rápida (21 dic 2026, auditoría de velocidad de Gestión de tienda): la página tardaba unos 22 s y casi todo era leer `ven_lineas_costo`.
-- Esa vista calcula el costo de la hoja de Costos de producto con una función por cada línea de pedido, y la página la leía en tandas de 1.000 filas: cada tanda
-- volvía a calcular casi todo (hasta 6,5 s por tanda). Esta función hace lo mismo en una sola pasada y calcula el costo una vez por producto y fecha (en un mes
-- el mismo producto-fecha se repite unas 5 veces). La regla es la de la vista (0992): primero la hoja, luego el costo vigente (por el mapeo o por el nombre), luego la
-- Matriz. Devuelve una sola respuesta JSON para no toparse con el límite de 1.000 filas. Solo la usa el servidor. No toca ningún dato.
-- Reversa: supabase/rollbacks/1063_rollback.sql

create or replace function ven_reporteria_costos(p_unidades uuid[], p_periodo date)
returns jsonb
language sql
stable
set search_path = public
as $$
with l as (
  select
    ol.orden_id, ol.linea, ol.producto_clave, ol.cantidad, ol.es_servicio, ol.costo_excel, o.fecha,
    case when ol.es_servicio then null else fin_producto_de_linea(ol.sku_maestro_id, ol.sku) end as pid
  from ven_orden_lineas ol
  join ven_ordenes o on o.id = ol.orden_id
  where o.unidad_id = any (p_unidades) and o.periodo = p_periodo
),
h as (
  select d.pid, d.fecha, fin_costo_hoja_en(d.pid, d.fecha) as costo
  from (select distinct pid, fecha from l where pid is not null) d
),
c as (
  select
    l.orden_id, l.linea, l.es_servicio, l.cantidad, l.costo_excel,
    h.costo as costo_hoja,
    coalesce(h.costo, cm.costo_vigente, cd.costo_vigente) as unitario
  from l
  left join h on h.pid = l.pid and h.fecha = l.fecha
  left join ven_productos_mapeo m on m.producto_clave = l.producto_clave
  left join fin_costo_vigente cm on cm.producto_clave = m.costo_clave
  left join fin_costo_vigente cd on cd.producto_clave = l.producto_clave
)
select coalesce(jsonb_agg(jsonb_build_object(
  'orden_id', c.orden_id,
  'linea', c.linea,
  'costo', case
    when c.es_servicio then 0
    when c.unitario is not null then round(c.cantidad * c.unitario, 2)
    else c.costo_excel
  end,
  'costo_fuente', case
    when c.es_servicio then 'servicio'
    when c.unitario is not null then 'costo_vigente'
    when c.costo_excel is not null then 'excel'
    else 'sin_costo'
  end,
  'costo_hoja', c.costo_hoja::numeric(14, 6)
)), '[]'::jsonb)
from c;
$$;

-- Solo el servidor (clave de servicio), como la función de la hoja de costos que usa.
revoke all on function ven_reporteria_costos(uuid[], date) from public, anon, authenticated;
grant execute on function ven_reporteria_costos(uuid[], date) to service_role;

notify pgrst, 'reload schema';

-- Revisión: debe decir QUEDÓ.
select case
  when to_regprocedure('ven_reporteria_costos(uuid[],date)') is not null
   and has_function_privilege('service_role', 'ven_reporteria_costos(uuid[],date)', 'execute')
  then 'QUEDÓ: ven_reporteria_costos existe y el servidor puede usarla'
  else 'REVISAR: falta la función ven_reporteria_costos o su permiso'
end as resultado;
