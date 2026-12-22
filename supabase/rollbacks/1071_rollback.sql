-- Reversa de 1071: se pierde lo elegido sin entregar (vuelve a sugerirse).
alter table despacho_pedidos_inventario_items drop column if exists salida_elegida;
notify pgrst, 'reload schema';
