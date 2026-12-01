-- Corrige la 0378 (30 nov 2026): la columna SKU del Excel de Finanzas trae a veces notas o el SKU de otro producto, y unir por ella dejó líneas en un producto equivocado (un delineador en un magnesio).
--
--   1) `ven_completar_lineas` ya no une por el SKU: solo por el nombre exacto, con al menos 3 líneas unidas a un único producto, y nunca a una variante (el nombre no dice el color ni la talla).
--      El SKU de las tiendas de Shopify («N.º/SKU») sigue uniéndose como siempre, desde Productos de Shopify.
--   2) Se quitan las uniones nuevas de la 0378, salvo las revisadas una por una (`buenas`), las de un nombre que ya estaba unido a ese producto y las que respaldan las uniones de Productos de Shopify.
--   3) Se vuelve a completar con la regla nueva.
--
-- La cantidad, el precio y el estado de los pedidos no se tocan. Se puede correr de nuevo. Reversa: la de 0378 (devuelve las uniones de antes de las dos).

create or replace function ven_completar_lineas(p_ordenes uuid[] default null)
returns jsonb
language plpgsql set search_path = public
as $$
declare
  v_nombre integer := 0;
  v_individual integer := 0;
  v_pack integer := 0;
begin
  -- 1) Por el nombre exacto.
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
  ),
  prueba as (
    select k.clave, l.sku_maestro_id as id, coalesce(p.base, l.sku_maestro_id) as base, l.cantidad >= 2 as varias, count(*) as n
    from (select distinct s.clave from sin s) k
    join ven_orden_lineas l on lower(btrim(l.producto)) = k.clave and l.sku_maestro_id is not null and not l.es_servicio
    left join ven_packs_de_dos() p on p.pack = l.sku_maestro_id
    group by 1, 2, 3, 4
  ),
  claras as (
    select q.clave from prueba q join skus_maestros s on s.id = q.base
    group by q.clave
    having count(distinct q.base) = 1 and sum(q.n) >= 3 and bool_and(s.padre_id is null)
  ),
  -- De las uniones de ese nombre, la más usada con su misma clase de cantidad.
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

  return jsonb_build_object('por_nombre', v_nombre, 'a_individual', v_individual, 'a_pack', v_pack);
end
$$;

-- Quitar lo mal unido. `buenas`: nombre de la línea (patrón), producto y, si el nombre no dice la variante, lo que debe decir el SKU del Excel.
with buenas (patron, codigo, patron_sku) as (
  values
    ('aceite batana 100%', 'ACEITE/BATANA/ROMERO', null),
    ('aceite de oregano en capsulas%', 'ACEITE/OREGANO/CAPSULAS/300SG/VERDE', null),
    ('oreganoil%', 'ACEITE/OREGANO/CAPSULAS/180SG/BLANCO', null),
    ('aceite natural veganic%', 'ACEITE/VEGANIC/OIL', null),
    ('vegan hair growth oil%', 'ACEITE/VEGANIC/OIL', null),
    ('aceite reafirmante lefun%', 'LEFUN/BODY/OIL', null),
    ('afeitadora corporal dual head%', 'AFEITADORA/ELECTRICA/DOBLE/ROSADO', '%rosa%'),
    ('aged garlic extract%', 'AGED/GARLIC/EXTRACT/AJO/300SG', null),
    ('alphatouch lure her%', 'PERFUME/FEROMONAS/ALLURE', null),
    ('perfume de feromonas lure her%', 'PERFUME/FEROMONAS/ALLURE', null),
    ('perfume de feromonas%her los%', 'PERFUME/PHEROMONAS/HER', null),
    ('anti-ronquidos%', 'DISPOSITIVO/ANTIRRONQUIDOS', null),
    ('ashwagandha%', 'ASHWAGANDHA/CAPSULAS', null),
    ('b%lsamo de sebo%', 'EVIL/GOODS', null),
    ('b%lsamo estimulante de barba%', 'BALSAMO/ESTIMULADOR/BARBA', null),
    ('banda de ejercicios con pedal%', 'BANDA/EJERCICIO/PEDALES/MORADO', '%morad%'),
    ('banda de ejercicios con pedal%', 'BANDA/EJERCICIO/PEDALES/ROSA', '%rosa%'),
    ('base corrector zephoco%natural%', 'BASE/MAQUILLAJE/ZEPHOCO/NATURAL', null),
    ('base de maquillaje inteligente%', 'BASE/INTELIGENTE/STICK', null),
    ('c%ndida cleanse%', 'CANDIDA/CLEANSE', null),
    ('capilox%', 'DHT/BLOCKER', null),
    ('c%psulas puras de shilajit%', 'SHILAJIT/CAPSULA/8EN1', null),
    ('complejo vitaminico b12%', 'VITAMINA/LIQUIDA/B12', null),
    ('corrector de postura%', 'CORRECTOR/POSTURA', null),
    ('creatina monohidratada%', 'CREATINA/FOR/WOMEN', null),
    ('curcumin 95%', 'TURMERIC/CURCUMIN', null),
    ('ducha de mano%', 'CABEZAL/DUCHA', null),
    ('lemme burn%', 'LEMME/BURN', null),
    ('lemme purr%', 'LEMME/PURR', null),
    ('mini ventilador port%', 'VENTILADOR/PORTATIL/MF019/VERDE', '%verde%'),
    ('nad%catakor%', 'NAD/ADVANCE/CATA', null),
    ('nad%resveratrol%', 'NAD/ADVANCE/CATA', null),
    ('suplemento nad%resveratrol%', 'NAD/RESVERATROL/REUS', null),
    ('purely nutrient ethiopian%', 'ETHIOPIAN/BLACK/SEED', null),
    ('repelente ultras%', 'REPELENTE/MULTIFUNCION/ULTRASONICO', null),
    ('rhodiola rosea%', 'RHODIOLA/ROSEA', null),
    ('serum para despu%', 'TRULY/SMOOTH/LEGEND', '%smooth%'),
    ('shampoo anticaspa con disulfuro%', 'SHAMPOO/ANTICASPA/HOEGOA', null),
    ('tinnidrop%', 'TINNIDROP/SPRAY/OIDO', null),
    ('truefem%', 'TRUE/FEM/BALANCE', null),
    ('truly jelly booster%', 'TRULY/JELLY/BOOSTER', null),
    ('truly soft serve%', 'TONICO/DEPILACION/TRULY/SOFT/SERVE', null)
),
packs as (select d.pack, d.base from ven_packs_de_dos() d),
-- Los nombres que ya estaban unidos a un único producto antes de la 0378.
claras as (
  select lower(btrim(l.producto)) as nombre, min(coalesce(p.base, a.sku_maestro_id)::text)::uuid as base
  from ven_orden_lineas l
  join ven_orden_lineas_antes_0378 a on a.orden_id = l.orden_id and a.linea = l.linea and a.sku_maestro_id is not null
  left join packs p on p.pack = a.sku_maestro_id
  group by 1
  having count(distinct coalesce(p.base, a.sku_maestro_id)) = 1
),
-- Lo que respaldan las uniones de Productos de Shopify (por SKU o por el nombre del producto).
tienda as (
  select lower(btrim(coalesce(v.sku, ''))) as sku, lower(btrim(v.producto_titulo)) as titulo, coalesce(p.base, v.sku_maestro_id) as base
  from tienda_variantes v
  left join packs p on p.pack = v.sku_maestro_id
  where v.sku_maestro_id is not null
),
quitar as (
  select l.orden_id, l.linea
  from ven_orden_lineas l
  join ven_orden_lineas_antes_0378 a on a.orden_id = l.orden_id and a.linea = l.linea and a.sku_maestro_id is null
  left join packs p on p.pack = l.sku_maestro_id
  join skus_maestros s on s.id = coalesce(p.base, l.sku_maestro_id)
  where l.sku_maestro_id is not null
    and not exists (select 1 from claras c where c.nombre = lower(btrim(l.producto)) and c.base = s.id)
    and not exists (select 1 from tienda t where t.base = s.id and ((t.sku <> '' and t.sku = lower(btrim(coalesce(l.sku, '')))) or t.titulo = lower(btrim(l.producto))))
    and not exists (
      select 1 from buenas b
      where b.codigo = s.codigo and lower(btrim(l.producto)) like b.patron and (b.patron_sku is null or lower(coalesce(l.sku, '')) like b.patron_sku))
)
update ven_orden_lineas l set sku_maestro_id = null
from quitar q
where l.orden_id = q.orden_id and l.linea = q.linea;

notify pgrst, 'reload schema';

-- Cuántas quedan unidas de las nuevas y cuántas sin producto, tras completar con la regla nueva.
select ven_completar_lineas() as resultado;
