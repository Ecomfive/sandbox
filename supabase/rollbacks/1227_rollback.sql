-- Reversa de 1227_tienda_oferta_ve.sql: quita la tienda Oferta VE (solo si todavía no se conectó a Shopify), su unidad de Finanzas y la entidad Venezuela, si nada las usa.
delete from tiendas t using paises p where t.pais_id = p.id and p.codigo = 'VE' and t.nombre = 'Oferta VE' and t.estado = 'por_conectar';
delete from fin_unidades u where u.nombre = 'OFERTA VE' and not exists (select 1 from ven_ordenes o where o.unidad_id = u.id) and not exists (select 1 from fin_movimientos m where m.unidad_id = u.id);
delete from fin_entidades e where e.codigo = 'VE' and not exists (select 1 from fin_unidades u where u.entidad_id = e.id);
notify pgrst, 'reload schema';
