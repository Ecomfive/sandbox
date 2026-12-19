-- Filtro de productos (19 dic 2026, pedido de Hernán): nuevo «Estado del Registro» «Enviado a Cotización», entre «Cotizar» y
-- «Cotizado»: el producto ya se le mandó al proveedor para que lo cotice.

alter table wms_filtro_productos drop constraint if exists wms_filtro_productos_estado_registro_check;
alter table wms_filtro_productos add constraint wms_filtro_productos_estado_registro_check
  check (estado_registro in ('en_cola', 'enviado_a_test', 'cotizar', 'enviado_cotizacion', 'cotizado', 'aprobado', 'descartado'));

notify pgrst, 'reload schema';

-- Cómo quedó.
select case
  when exists (select 1 from pg_constraint where conname = 'wms_filtro_productos_estado_registro_check' and conrelid = 'wms_filtro_productos'::regclass and pg_get_constraintdef(oid) like '%enviado_cotizacion%')
  then 'QUEDÓ: Filtro de productos acepta «Enviado a Cotización»'
  else 'REVISAR: falta el estado nuevo'
end as resultado;
