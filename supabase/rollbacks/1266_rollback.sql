-- Reversa de 1266: quita las especificaciones que anotó el proveedor (las fotos reales quedan en la compra y en el bucket).
alter table proveedor_pedidos
  drop column if exists contenido_cantidad,
  drop column if exists contenido_unidad,
  drop column if exists peso_g,
  drop column if exists largo_cm,
  drop column if exists ancho_cm,
  drop column if exists alto_cm;

notify pgrst, 'reload schema';
