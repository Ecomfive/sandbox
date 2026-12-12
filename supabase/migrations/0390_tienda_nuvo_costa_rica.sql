-- Gestión de tienda › Nuvo Costa Rica (12 dic 2026, pedido de Jhokser: «vamos a integrar la tienda de Nuvo Costa Rica en la gestión de tienda; al principio solo
-- lectura»). La primera tienda de Costa Rica: queda «por conectar». Su app de Shopify («Ecomfive Sistema», solo lectura: read_orders, read_customers,
-- read_products y read_fulfillments) ya está creada e instalada en la tienda `taxsmt-gc.myshopify.com`. Para que lea hacen falta tres variables en Vercel
-- (SHOPIFY_NUVO_COSTA_RICA_CLIENT_ID, SHOPIFY_NUVO_COSTA_RICA_CLIENT_SECRET y SHOPIFY_NUVO_COSTA_RICA_DOMINIO) y «Conectar» en Tiendas Shopify. La escritura en
-- Shopify (`escribe_shopify`, migración 0337) queda apagada. Sus pedidos van en colones (₡); la tienda se une a su unidad de Finanzas «NUVO COSTA RICA» por el nombre.
-- Se puede correr de nuevo sin efecto. Reversa: supabase/rollbacks/0390_rollback.sql
insert into tiendas (nombre, pais_id, moneda, orden)
select 'Nuvo Costa Rica', p.id, 'CRC', 1 from paises p where p.codigo = 'CR'
on conflict (pais_id, nombre) do nothing;

notify pgrst, 'reload schema';

-- Revisión: las dos deben decir «sí». La segunda confirma que la unidad de Finanzas es de Costa Rica (de eso dependen los teléfonos y la confirmación con IA).
select 'tienda Nuvo Costa Rica creada' as que,
  case when exists (select 1 from tiendas t join paises p on p.id = t.pais_id where p.codigo = 'CR' and t.nombre = 'Nuvo Costa Rica') then 'sí' else 'NO' end as quedo
union all
select 'unidad NUVO COSTA RICA es de Costa Rica',
  case when exists (select 1 from fin_unidades u join paises p on p.id = u.pais_id where u.nombre = 'NUVO COSTA RICA' and p.codigo = 'CR') then 'sí' else 'NO' end;
