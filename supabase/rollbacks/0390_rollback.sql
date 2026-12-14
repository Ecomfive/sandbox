-- Reversa de 0390_tienda_nuvo_costa_rica.sql: quita la tienda Nuvo Costa Rica (solo si todavía no se conectó a Shopify; sus órdenes no se tocan).
delete from tiendas t using paises p where t.pais_id = p.id and p.codigo = 'CR' and t.nombre = 'Nuvo Costa Rica' and t.estado = 'por_conectar';
notify pgrst, 'reload schema';
