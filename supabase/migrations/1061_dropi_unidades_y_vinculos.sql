-- Pedidos Dropi › Costos (21 dic 2026, revisión de María José sobre septiembre): tres arreglos de Gestión de IDs Dropi de Panamá.
--   1. Campo nuevo «unidades_publicacion»: cuántas unidades del producto vinculado lleva la publicación. Un pack de 2 vinculado al producto
--      simple cuesta 2 veces el producto (antes costaba 1). Por defecto 1: lo que ya existe no cambia.
--   2. Las publicaciones con ventas que no estaban en Gestión de IDs (viejas o archivadas en Dropi): se traen como «archivadas» con el
--      nombre que traen las órdenes y se vinculan al producto que dijo María José (su lista), con sus unidades. Nada se publica ni se cambia
--      en Dropi: solo queda el registro en el sistema para que su costo se calcule.
--   3. La publicación 8405 estaba vinculada al Set Banda de Ejercicio Rosa; pasa a Banda de Ejercicio con Pedales (el producto padre, #328, cuyas
--      variantes #26, #27 y #28 comparten compra y costo). El pack de Extracto de Ajo (9046) lleva 2 unidades.
-- Lo que no se tocó porque falta una decisión: 8985 (Truly Soft Serve + Jelly Booster PACK 2: no hay un compuesto en Producto) queda sin vincular.
-- Cada cambio solo se aplica si la publicación sigue como estaba (sin producto, o con el producto de antes), y lo anterior se guarda en
-- `respaldo_dropi_unidades_vinculos_1061` por si hay que devolverlo. Se puede correr dos veces. Reversa: supabase/rollbacks/1061_rollback.sql.

alter table dropi_publicaciones add column if not exists unidades_publicacion integer not null default 1
  check (unidades_publicacion between 1 and 20);
comment on column dropi_publicaciones.unidades_publicacion is 'Unidades del producto vinculado que lleva la publicación (un pack de 2 = 2): el costo de una venta es N × el del producto (1061).';

create table if not exists respaldo_dropi_unidades_vinculos_1061 (
  publicacion_id uuid primary key,
  dropi_id text,
  sku_maestro_id_antes uuid,
  unidades_antes integer,
  /** true = la publicación la trajo esta migración (antes no existía): la reversa la deja sin producto. */
  creada boolean not null default false,
  guardado_en timestamptz not null default now()
);
alter table respaldo_dropi_unidades_vinculos_1061 enable row level security;
revoke all on respaldo_dropi_unidades_vinculos_1061 from anon, authenticated;
grant all on respaldo_dropi_unidades_vinculos_1061 to service_role;

-- Lo que dijo María José, por ID de Dropi: el número del producto en Producto y las unidades que lleva la publicación.
drop table if exists pg_temp._vinculos_1061;
create temporary table _vinculos_1061 (dropi_id text primary key, nombre text, sku_numero integer, unidades integer not null default 1);
insert into _vinculos_1061 (dropi_id, nombre, sku_numero, unidades) values
  ('10090', 'MAGNESIUM TOTARIA 12 en 1', 475, 1),
  ('10092', 'P-D MAGNESIUM TOTARIA 12 en 1', 475, 1),
  ('9682', 'P-JS MultiCollagen en polvo PACK 2', 125, 2),
  ('8746', 'Lentes One Reader de buena calidad', 105, 1),
  ('7780', 'LIVER - Apoyo para Desintoxicación', 110, 1),
  ('7169', 'EVIL GOODS! frasco de vidrio', 75, 1),
  ('8517', 'Anti-HPV', 16, 1),
  ('6683', 'BANDA MOLDEADORA DE CINTURA DE AVISPA', 25, 1),
  ('8725', 'RYZE cafe en polvo con hongos', 145, 1),
  ('7782', 'ALMOHADA DE RELAJACION VIAJERA', 14, 1),
  ('8717', 'Turmeric Pure Curcumin 120 capsulas', 183, 1),
  ('8536', 'Cabezal de Ducha', 43, 1),
  ('8399', 'Escoba de Limpíeza 3 en 1 - Pack 2', 77, 2),
  ('7337', 'King Maker 120 capsulas', 99, 1),
  ('8715', 'MASCARILLA CAPILAR ALISADORA FINO', 1291, 1),
  ('7217', 'TONICO TRULY GLAZED DONUT', 176, 1),
  ('8535', 'Truly Buns Of Glowry', 178, 1),
  ('8990', 'Lemme Purr 60 capsulas', 104, 1),
  ('9494', 'Purifying Gel Exfoliante Pack 2', 88, 2),
  ('7817', 'SPRAY PARA CICATRICES 20GR', 170, 1),
  ('8986', 'Truly Buns Of Glowry y Soft Serve PACK 2', 1330, 1),
  ('8539', 'Truly Crema Coco Cloud', 179, 1),
  ('8520', 'TRULY SMOOTH LEGEND AFTER SHAVE 90ML', 181, 1),
  ('8937', 'Varicox Bee Venom Spray 30ML', 188, 1),
  ('8435', 'SHILAJIL ULTRA 60CAP', null, 1);

-- 1) Respaldo de lo que ya existía y se va a tocar (las publicaciones que ya están, más la 8405 y la 9046).
insert into respaldo_dropi_unidades_vinculos_1061 (publicacion_id, dropi_id, sku_maestro_id_antes, unidades_antes)
select p.id, p.dropi_id, p.sku_maestro_id, p.unidades_publicacion
from dropi_publicaciones p
where p.pais_id = (select id from paises where codigo = 'PA')
  and (p.dropi_id in (select dropi_id from _vinculos_1061) or p.dropi_id in ('8405', '9046'))
on conflict (publicacion_id) do nothing;

-- 2) Las que no estaban: se traen archivadas, vinculadas a su producto. «origen = dropi»: nacieron en Dropi, no en el sistema.
insert into dropi_publicaciones (pais_id, nombre, dropi_id, estado, estado_publicacion, origen, sku_maestro_id, unidades_publicacion)
select (select id from paises where codigo = 'PA'), v.nombre, v.dropi_id, 'archivado', 'archivado', 'dropi',
       (select s.id from skus_maestros s where s.numero = v.sku_numero), v.unidades
from _vinculos_1061 v
where not exists (
  select 1 from dropi_publicaciones p
  where p.pais_id = (select id from paises where codigo = 'PA') and p.dropi_id = v.dropi_id
);

-- Las recién traídas también quedan anotadas (creada = true), para que la reversa sepa cuáles son.
insert into respaldo_dropi_unidades_vinculos_1061 (publicacion_id, dropi_id, sku_maestro_id_antes, unidades_antes, creada)
select p.id, p.dropi_id, null, 1, true
from dropi_publicaciones p
where p.pais_id = (select id from paises where codigo = 'PA') and p.dropi_id in (select dropi_id from _vinculos_1061)
  and not exists (select 1 from respaldo_dropi_unidades_vinculos_1061 r where r.publicacion_id = p.id)
on conflict (publicacion_id) do nothing;

-- 3) Las que ya estaban archivadas sin producto (10090, 10092, 8399): se vinculan, solo si siguen sin producto.
update dropi_publicaciones p
set sku_maestro_id = (select s.id from skus_maestros s where s.numero = v.sku_numero), unidades_publicacion = v.unidades, actualizado_en = now()
from _vinculos_1061 v
where p.pais_id = (select id from paises where codigo = 'PA') and p.dropi_id = v.dropi_id
  and p.sku_maestro_id is null and v.sku_numero is not null
  and v.dropi_id in ('10090', '10092', '8399');

-- 4) La 8405 deja el Set Banda de Ejercicio Rosa (#158) por Banda de Ejercicio con Pedales (#328); el pack de ajo (9046) lleva 2 unidades.
update dropi_publicaciones p
set sku_maestro_id = (select s.id from skus_maestros s where s.numero = 328), actualizado_en = now()
where p.pais_id = (select id from paises where codigo = 'PA') and p.dropi_id = '8405'
  and p.sku_maestro_id = (select s.id from skus_maestros s where s.numero = 158);

update dropi_publicaciones p
set unidades_publicacion = 2, actualizado_en = now()
where p.pais_id = (select id from paises where codigo = 'PA') and p.dropi_id = '9046' and p.unidades_publicacion = 1;

notify pgrst, 'reload schema';

-- Revisión: cuántas de la lista quedaron en Gestión de IDs y con producto (deben ser 25 y 24: la 8435 queda sin producto), las unidades de las
-- de 2 (9682, 8399, 9494, 9046), a qué producto apunta la 8405 (#328), 27 filas en el respaldo y que la clave pública no puede leerlo.
select
  (select count(*) from dropi_publicaciones p join _vinculos_1061 v on v.dropi_id = p.dropi_id where p.pais_id = (select id from paises where codigo = 'PA')) as de_la_lista_en_gestion_de_ids,
  (select count(*) from dropi_publicaciones p join _vinculos_1061 v on v.dropi_id = p.dropi_id where p.pais_id = (select id from paises where codigo = 'PA') and p.sku_maestro_id is not null) as con_producto,
  (select string_agg(p.dropi_id || '=' || p.unidades_publicacion, ', ' order by p.dropi_id) from dropi_publicaciones p where p.pais_id = (select id from paises where codigo = 'PA') and p.unidades_publicacion > 1) as de_mas_de_una_unidad,
  (select s.numero from dropi_publicaciones p join skus_maestros s on s.id = p.sku_maestro_id where p.pais_id = (select id from paises where codigo = 'PA') and p.dropi_id = '8405') as producto_de_la_8405,
  (select count(*) from respaldo_dropi_unidades_vinculos_1061) as filas_en_el_respaldo,
  has_table_privilege('anon', 'respaldo_dropi_unidades_vinculos_1061', 'select') as anon_lee_respaldo;
