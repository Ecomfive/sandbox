-- Reversa de 1249_cambios_reembolsos_plantilla.sql: quita las columnas nuevas de Cambios y reembolsos y deja el bucket como antes.
-- Se pierden los datos de la plantilla nueva (etapa, código, cuenta, pruebas, validación y pago). Las solicitudes y su estado de Monday quedan.
drop index if exists mon_postventa_etapa;
alter table mon_postventa
  drop column if exists etapa, drop column if exists codigo, drop column if exists lineas, drop column if exists enviar_lineas,
  drop column if exists penal_monto, drop column if exists penal_motivo, drop column if exists deducciones, drop column if exists productos_total,
  drop column if exists total_solicitud, drop column if exists pago_forma, drop column if exists saldo_pedido, drop column if exists saldo_monto,
  drop column if exists pruebas, drop column if exists se_retira, drop column if exists validado_por, drop column if exists validado_en,
  drop column if exists info_pedida, drop column if exists salida_en, drop column if exists reembolso_pagado, drop column if exists reembolso_cuenta_id,
  drop column if exists reembolso_cuenta, drop column if exists reembolso_fecha, drop column if exists reembolso_referencia,
  drop column if exists reembolsado_por, drop column if exists reembolsado_en, drop column if exists cancelado_motivo,
  drop column if exists envio_por, drop column if exists entregado_en;
update storage.buckets set file_size_limit = 10485760, allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'] where id = 'postventa-adjuntos';
notify pgrst, 'reload schema';
select case when not exists (select 1 from information_schema.columns where table_name = 'mon_postventa' and column_name = 'etapa') then 'quedó: reversa de la 1249' else 'NO quedó' end as resultado;
