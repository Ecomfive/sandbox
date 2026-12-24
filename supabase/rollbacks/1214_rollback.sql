alter table fin_precios_tienda drop constraint if exists fin_precios_tienda_pkey;
delete from fin_precios_tienda a using fin_precios_tienda b where a.sku_maestro_id = b.sku_maestro_id and a.tienda = b.tienda and a.vigente_desde < b.vigente_desde;
delete from fin_precios_tienda where precio is null;
alter table fin_precios_tienda alter column precio set not null;
alter table fin_precios_tienda drop column if exists vigente_desde;
alter table fin_precios_tienda add constraint fin_precios_tienda_pkey primary key (sku_maestro_id, tienda);
