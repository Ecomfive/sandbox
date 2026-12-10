-- 1015 · Compras: la factura de cada compra como archivo, para enlazarla a su línea del libro (10 dic 2026).
-- Reversa: supabase/rollbacks/1015_rollback.sql. Se puede correr dos veces.
--
-- Hasta hoy la factura de una compra era solo una casilla. Ahora Finanzas la sube en Compras › Pagos asignados (imagen o
-- PDF, bucket privado «wms-compras», carpeta «facturas-compras/<compra>/») y el sistema la copia como comprobante a la
-- línea de esa orden en el libro (el desglose que crea la conciliación bancaria, migración 1012).

alter table wms_compras add column if not exists factura_ruta text;
alter table wms_compras add column if not exists factura_nombre text check (factura_nombre is null or char_length(factura_nombre) <= 200);
alter table wms_compras add column if not exists factura_subida_en timestamptz;
alter table wms_compras add column if not exists factura_subida_por_nombre text;

notify pgrst, 'reload schema';

-- Revisión: debe decir «quedó».
select case
  when (select count(*) from information_schema.columns where table_name = 'wms_compras' and column_name in ('factura_ruta', 'factura_nombre', 'factura_subida_en', 'factura_subida_por_nombre')) = 4
  then 'quedó: cada compra puede guardar su factura'
  else 'NO quedó: revisa el error de arriba'
end as resultado;
