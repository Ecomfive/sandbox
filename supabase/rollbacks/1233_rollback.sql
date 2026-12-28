-- Reversa de 1233: quita los índices `_sin_esp` y devuelve `fin_costos_hoja_de_lineas` a la 1224. No toca datos.
-- Con los espacios ENCENDIDOS, para quitar solo los índices que sobran corre únicamente el primer bloque.
do $$
declare r record;
begin
  for r in select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'i' and relname like '%\_sin\_esp' loop
    execute format('drop index if exists public.%I', r.relname);
  end loop;
end $$;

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
drop function if exists fin_productos_de_skus(text[]);
notify pgrst, 'reload schema';
