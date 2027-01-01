-- Reversa de 1278: quita las notas del producto que escribió el proveedor (las fotos reales quedan en la compra y en el bucket).
alter table proveedor_pedidos
  drop column if exists notas_producto,
  drop column if exists notas_producto_es;

notify pgrst, 'reload schema';
