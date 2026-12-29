-- Cambios y reembolsos con plantilla única (28 dic 2026, pedido de María José con su PDF «Cambios y reembolsos en el sistema»). Columnas nuevas en
-- `mon_postventa` (la tabla ya está protegida por espacio desde la 1204; aquí no hay tabla nueva):
--   * `etapa`: los 7 estados nuevos, que cambian solos con cada botón. `estado` sigue guardando la etiqueta de Monday (el tablero de Monday no cambia).
--   * La plantilla: `codigo` (1234-CAM, -COM, -RET, -REE), `lineas` y `enviar_lineas` (productos con su precio), penalización y otras deducciones
--     con su motivo, el total, cómo se le paga (transferencia o saldo a favor) y `pruebas` (fotos, capturas y videos).
--   * Despacho valida: `se_retira`, quién y cuándo, y la información que pidió. Finanzas paga: valor, cuenta de donde sale, fecha, referencia.
--   * `cancelado_motivo`: por qué se archivó una solicitud. `envio_por` (delivery o Servientrega) y `entregado_en` (cuándo se entregó el reparto).
-- El bucket `postventa-adjuntos` acepta además videos (MP4, MOV, WEBM) y archivos de hasta 50 MB.
-- Se puede correr de nuevo sin efecto. Reversa: `supabase/rollbacks/1249_rollback.sql`.

alter table mon_postventa add column if not exists etapa text;
alter table mon_postventa drop constraint if exists mon_postventa_etapa_check;
alter table mon_postventa add constraint mon_postventa_etapa_check check (etapa is null or etapa in ('por_validar', 'falta_informacion', 'por_preparar', 'asignado', 'por_reembolsar', 'pagado', 'hecho'));
alter table mon_postventa add column if not exists codigo text check (codigo is null or length(codigo) <= 40);
alter table mon_postventa add column if not exists lineas jsonb;
alter table mon_postventa add column if not exists enviar_lineas jsonb;
alter table mon_postventa add column if not exists penal_monto numeric(12, 2) check (penal_monto is null or penal_monto >= 0);
alter table mon_postventa add column if not exists penal_motivo text check (penal_motivo is null or length(penal_motivo) <= 200);
alter table mon_postventa add column if not exists deducciones jsonb not null default '[]';
alter table mon_postventa add column if not exists productos_total numeric(12, 2) check (productos_total is null or productos_total >= 0);
alter table mon_postventa add column if not exists total_solicitud numeric(12, 2) check (total_solicitud is null or total_solicitud >= 0);
alter table mon_postventa add column if not exists pago_forma text check (pago_forma is null or pago_forma in ('transferencia', 'saldo'));
alter table mon_postventa add column if not exists saldo_pedido text check (saldo_pedido is null or length(saldo_pedido) <= 40);
alter table mon_postventa add column if not exists saldo_monto numeric(12, 2) check (saldo_monto is null or saldo_monto >= 0);
alter table mon_postventa add column if not exists pruebas text[] not null default '{}';
alter table mon_postventa add column if not exists se_retira boolean;
alter table mon_postventa add column if not exists validado_por uuid references perfiles(id) on delete set null;
alter table mon_postventa add column if not exists validado_en timestamptz;
alter table mon_postventa add column if not exists info_pedida text check (info_pedida is null or length(info_pedida) <= 500);
alter table mon_postventa add column if not exists salida_en timestamptz;
alter table mon_postventa add column if not exists reembolso_pagado numeric(12, 2) check (reembolso_pagado is null or reembolso_pagado >= 0);
alter table mon_postventa add column if not exists reembolso_cuenta_id uuid;
alter table mon_postventa add column if not exists reembolso_cuenta text check (reembolso_cuenta is null or length(reembolso_cuenta) <= 120);
alter table mon_postventa add column if not exists reembolso_fecha date;
alter table mon_postventa add column if not exists reembolso_referencia text check (reembolso_referencia is null or length(reembolso_referencia) <= 80);
alter table mon_postventa add column if not exists reembolsado_por uuid references perfiles(id) on delete set null;
alter table mon_postventa add column if not exists reembolsado_en timestamptz;
alter table mon_postventa add column if not exists cancelado_motivo text check (cancelado_motivo is null or length(cancelado_motivo) <= 300);
alter table mon_postventa add column if not exists envio_por text check (envio_por is null or envio_por in ('delivery', 'servientrega'));
alter table mon_postventa add column if not exists entregado_en timestamptz;

create index if not exists mon_postventa_etapa on mon_postventa (etapa) where archivado_en is null;

comment on column mon_postventa.etapa is 'Los 7 estados nuevos (28 dic 2026). estado guarda la etiqueta que se escribe en Monday.';
comment on column mon_postventa.pruebas is 'Las pruebas de la solicitud (storage:ruta en postventa-adjuntos): fotos, capturas y videos. Obligatorias al crear.';

update storage.buckets
set file_size_limit = 52428800,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf', 'video/mp4', 'video/quicktime', 'video/webm']
where id = 'postventa-adjuntos';

notify pgrst, 'reload schema';

select case
  when exists (select 1 from information_schema.columns where table_name = 'mon_postventa' and column_name = 'etapa')
   and exists (select 1 from information_schema.columns where table_name = 'mon_postventa' and column_name = 'cancelado_motivo')
   and exists (select 1 from information_schema.columns where table_name = 'mon_postventa' and column_name = 'entregado_en')
   and exists (select 1 from storage.buckets where id = 'postventa-adjuntos' and 'video/mp4' = any(allowed_mime_types))
  then 'quedó: Cambios y reembolsos con plantilla única'
  else 'NO quedó: revisa el error de arriba'
end as resultado;
