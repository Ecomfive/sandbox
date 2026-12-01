-- Pedidos de tienda: unidades de un 2x1 y líneas «Sin vincular» (30 nov 2026, regla de Jhokser). La cantidad, el precio y el estado de los pedidos no se tocan; solo `ven_orden_lineas.sku_maestro_id`.
--
--   1) Una línea sin producto toma el de otras líneas con su mismo SKU (o, si su SKU no se conoce, su mismo nombre), solo si apuntan a un único producto (el pack de 2 y su individual son el mismo).
--      Lo que una persona dejó sin unir (o marcó «no sale de bodega») en Productos de Shopify no se une.
--   2) Cantidad 2 o más en un pack de 2 → producto individual (la cantidad ya son unidades). Cantidad 1 de un «2x1» o «pack de 2» unida al individual → su pack de 2.
--
-- La función la llama el sistema al guardar pedidos; al correr este archivo se aplica una vez a todo el historial. Antes queda una copia de las uniones en `ven_orden_lineas_antes_0378`.
-- Se puede correr de nuevo. Reversa: supabase/rollbacks/0378_rollback.sql

create index if not exists ven_orden_lineas_sku_texto on ven_orden_lineas (lower(btrim(sku))) where sku is not null;
create index if not exists ven_orden_lineas_nombre_texto on ven_orden_lineas (lower(btrim(producto)));

create or replace function ven_packs_de_dos()
returns table (pack uuid, base uuid)
language sql stable set search_path = public
as $$
  select c.combo_id, (array_agg(c.componente_id))[1]
  from sku_maestro_componentes c
  group by c.combo_id
  having count(*) = 1 and min(c.cantidad) = 2
$$;

create or replace function ven_completar_lineas(p_ordenes uuid[] default null)
returns jsonb
language plpgsql set search_path = public
as $$
declare
  v_sku integer := 0;
  v_nombre integer := 0;
  v_individual integer := 0;
  v_pack integer := 0;
begin
  -- 1a) Por el SKU.
  with excluidos as (
    select distinct lower(btrim(v.sku)) as sku from tienda_variantes v
    where btrim(coalesce(v.sku, '')) <> '' and v.sku_maestro_id is null and (v.vinculado_por is not null or v.no_fisico)
  ),
  sin as (
    select l.orden_id, l.linea, lower(btrim(l.sku)) as clave, l.cantidad >= 2 as varias
    from ven_orden_lineas l
    where l.sku_maestro_id is null and not l.es_servicio and btrim(coalesce(l.sku, '')) <> ''
      and (p_ordenes is null or l.orden_id = any (p_ordenes))
      and lower(btrim(l.sku)) not in (select e.sku from excluidos e)
  ),
  prueba as (
    select k.clave, l.sku_maestro_id as id, coalesce(p.base, l.sku_maestro_id) as base, l.cantidad >= 2 as varias, count(*) as n
    from (select distinct s.clave from sin s) k
    join ven_orden_lineas l on l.sku is not null and lower(btrim(l.sku)) = k.clave and l.sku_maestro_id is not null and not l.es_servicio
    left join ven_packs_de_dos() p on p.pack = l.sku_maestro_id
    group by 1, 2, 3, 4
  ),
  claras as (select q.clave from prueba q group by q.clave having count(distinct q.base) = 1),
  -- De las uniones de esa clave, la más usada con su misma clase de cantidad.
  orden_de as (
    select q.clave, c.varias, q.id,
      row_number() over (partition by q.clave, c.varias order by coalesce(sum(q.n) filter (where q.varias = c.varias), 0) desc, sum(q.n) desc, q.id) as puesto
    from prueba q
    join claras k on k.clave = q.clave
    cross join (values (true), (false)) as c(varias)
    group by q.clave, c.varias, q.id
  )
  update ven_orden_lineas l set sku_maestro_id = o.id
  from sin s join orden_de o on o.clave = s.clave and o.varias = s.varias and o.puesto = 1
  where l.orden_id = s.orden_id and l.linea = s.linea;
  get diagnostics v_sku = row_count;

  -- 1b) Por el nombre exacto, en las líneas sin SKU o con un SKU que ninguna línea unida conoce.
  with excluidos as (
    select distinct lower(btrim(v.sku)) as sku from tienda_variantes v
    where btrim(coalesce(v.sku, '')) <> '' and v.sku_maestro_id is null and (v.vinculado_por is not null or v.no_fisico)
  ),
  sin as (
    select l.orden_id, l.linea, lower(btrim(l.producto)) as clave, l.cantidad >= 2 as varias
    from ven_orden_lineas l
    where l.sku_maestro_id is null and not l.es_servicio and btrim(l.producto) <> ''
      and (p_ordenes is null or l.orden_id = any (p_ordenes))
      and lower(btrim(coalesce(l.sku, ''))) not in (select e.sku from excluidos e)
      and (btrim(coalesce(l.sku, '')) = '' or not exists (
        select 1 from ven_orden_lineas x
        where x.sku is not null and lower(btrim(x.sku)) = lower(btrim(l.sku)) and x.sku_maestro_id is not null and not x.es_servicio))
  ),
  prueba as (
    select k.clave, l.sku_maestro_id as id, coalesce(p.base, l.sku_maestro_id) as base, l.cantidad >= 2 as varias, count(*) as n
    from (select distinct s.clave from sin s) k
    join ven_orden_lineas l on lower(btrim(l.producto)) = k.clave and l.sku_maestro_id is not null and not l.es_servicio
    left join ven_packs_de_dos() p on p.pack = l.sku_maestro_id
    group by 1, 2, 3, 4
  ),
  claras as (select q.clave from prueba q group by q.clave having count(distinct q.base) = 1),
  orden_de as (
    select q.clave, c.varias, q.id,
      row_number() over (partition by q.clave, c.varias order by coalesce(sum(q.n) filter (where q.varias = c.varias), 0) desc, sum(q.n) desc, q.id) as puesto
    from prueba q
    join claras k on k.clave = q.clave
    cross join (values (true), (false)) as c(varias)
    group by q.clave, c.varias, q.id
  )
  update ven_orden_lineas l set sku_maestro_id = o.id
  from sin s join orden_de o on o.clave = s.clave and o.varias = s.varias and o.puesto = 1
  where l.orden_id = s.orden_id and l.linea = s.linea;
  get diagnostics v_nombre = row_count;

  -- 2) Las unidades.
  update ven_orden_lineas l set sku_maestro_id = p.base
  from ven_packs_de_dos() p
  where l.sku_maestro_id = p.pack and l.cantidad >= 2 and not l.es_servicio
    and (p_ordenes is null or l.orden_id = any (p_ordenes));
  get diagnostics v_individual = row_count;

  update ven_orden_lineas l set sku_maestro_id = p.pack
  from (select distinct on (d.base) d.base, d.pack from ven_packs_de_dos() d order by d.base, d.pack) p
  where l.sku_maestro_id = p.base and l.cantidad < 2 and not l.es_servicio
    and l.producto ~* '(\m2\s*x\s*1\M|compra\s*1\s*y\s*lleva|lleva\s*1\s*gratis|\mpack\s*(de\s*)?-?\s*2\M)'
    and (p_ordenes is null or l.orden_id = any (p_ordenes));
  get diagnostics v_pack = row_count;

  return jsonb_build_object('por_sku', v_sku, 'por_nombre', v_nombre, 'a_individual', v_individual, 'a_pack', v_pack);
end
$$;

-- La copia de antes (para la reversa). Solo el servidor.
create table if not exists ven_orden_lineas_antes_0378 (
  orden_id uuid not null,
  linea smallint not null,
  sku_maestro_id uuid,
  primary key (orden_id, linea)
);
alter table ven_orden_lineas_antes_0378 enable row level security;
insert into ven_orden_lineas_antes_0378 (orden_id, linea, sku_maestro_id)
select orden_id, linea, sku_maestro_id from ven_orden_lineas
on conflict (orden_id, linea) do nothing;

notify pgrst, 'reload schema';

-- Una vez sobre todo el historial. Muestra cuántas líneas cambiaron.
select ven_completar_lineas() as resultado;
