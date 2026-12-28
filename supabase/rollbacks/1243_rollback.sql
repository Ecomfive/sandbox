-- Reversa de la 1243 (tipo del pedido de inventario). Los pedidos de «Productos nuevos» ya creados siguen existiendo, pero dejan de distinguirse de una solicitud.
alter table despacho_pedidos_inventario drop constraint if exists despacho_pedidos_inventario_tipo_check;
alter table despacho_pedidos_inventario drop column if exists tipo;
notify pgrst, 'reload schema';
