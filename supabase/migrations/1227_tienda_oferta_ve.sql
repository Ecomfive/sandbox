-- Gestión de tienda › Oferta VE (28 dic 2026, pedido de Jhokser: la tienda de Venezuela, primero solo lectura). La primera tienda de Venezuela: queda «por conectar».
-- Su app de Shopify («Ecomfive Sistema (lectura)»: read_orders, read_customers, read_products y read_fulfillments) se crea e instala en la tienda ywak5n-yy.myshopify.com;
-- para que lea hacen falta tres variables en Vercel (SHOPIFY_OFERTA_VE_CLIENT_ID, SHOPIFY_OFERTA_VE_CLIENT_SECRET y SHOPIFY_OFERTA_VE_DOMINIO) y «Conectar» en Tiendas
-- Shopify. La escritura en Shopify (`escribe_shopify`) queda apagada. Los pedidos de la tienda vienen en bolívares digitales (VED).
-- Además: Venezuela como entidad de Finanzas (en dólares, la moneda en que se llevan los precios) y la unidad «OFERTA VE» de esa entidad, que es a la que se une la tienda
-- por el nombre (`unidadDeTienda`: «Oferta VE» → «OFERTA VE»). Sin «on conflict»: desde la 1207 (espacios de trabajo) las llaves únicas de estas tablas llevan
-- `workspace_id`, y un `on conflict (nombre)` ya no encuentra su llave. Se puede correr de nuevo sin efecto. Reversa: supabase/rollbacks/1227_rollback.sql
insert into fin_entidades (codigo, razon_social, moneda, orden)
select 'VE', 'Venezuela', 'USD', 40
where not exists (select 1 from fin_entidades where codigo = 'VE');

update fin_entidades e set pais_id = p.id from paises p where e.pais_id is null and p.codigo = e.codigo;

insert into fin_unidades (nombre, clase, recibe_reparto, pais, orden)
select 'OFERTA VE', 'tienda', false, 'VE', 85
where not exists (select 1 from fin_unidades where nombre = 'OFERTA VE');

insert into tiendas (nombre, pais_id, moneda, orden)
select 'Oferta VE', p.id, 'VED', 1 from paises p
where p.codigo = 'VE' and not exists (select 1 from tiendas t where t.pais_id = p.id and t.nombre = 'Oferta VE');

notify pgrst, 'reload schema';

-- Revisión: las tres deben decir «sí». La tercera confirma que la unidad de Finanzas es de Venezuela (de eso dependen los teléfonos y la confirmación con IA).
select 'entidad Venezuela en Finanzas' as que,
  case when exists (select 1 from fin_entidades where codigo = 'VE') then 'sí' else 'NO' end as quedo
union all
select 'tienda Oferta VE creada',
  case when exists (select 1 from tiendas t join paises p on p.id = t.pais_id where p.codigo = 'VE' and t.nombre = 'Oferta VE') then 'sí' else 'NO' end
union all
select 'unidad OFERTA VE es de Venezuela',
  case when exists (select 1 from fin_unidades u join paises p on p.id = u.pais_id where u.nombre = 'OFERTA VE' and p.codigo = 'VE') then 'sí' else 'NO' end;
