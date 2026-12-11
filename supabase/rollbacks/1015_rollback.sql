-- Reversa de 1015 · Novedades de los pedidos de despacho. Se pierde lo anotado en las gestiones; los pedidos y sus confirmaciones no cambian.
alter table despacho_pedidos_inventario_items drop column if exists novedad_cero;
alter table despacho_pedidos_inventario_items drop column if exists novedad_gestion;
alter table despacho_pedidos_inventario_items drop column if exists novedad_gestionada_en;
alter table despacho_pedidos_inventario_items drop column if exists novedad_gestionada_por_nombre;
alter table despacho_pedidos_inventario_items drop column if exists novedad_huella;
notify pgrst, 'reload schema';
