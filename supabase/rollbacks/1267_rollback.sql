-- Reversa de 1267: quita la lista de comprobantes del pago semanal (los archivos quedan en el almacén `despacho-comprobantes`).
alter table despacho_semanas drop column if exists comprobantes_pago;

notify pgrst, 'reload schema';
