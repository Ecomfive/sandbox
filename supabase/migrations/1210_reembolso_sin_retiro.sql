-- 1210 · Reembolso sin retiro (23 dic 2026, pedido de María José).
--
-- A veces se reembolsa un pedido y al cliente no se le retira el producto (se lo queda). Despacho (Yiletsi) lo llevaba en una lista aparte.
-- Ahora es un origen más de `wms_diferencias`: «reembolso_sin_retiro», con motivo «sin_retiro» y el número de pedido obligatorio (lo exige la pantalla).
-- No mueve el inventario (la unidad ya salió con el pedido): llega a Finanzas › Mermas por aprobar con su costo, a cargo de la tienda del pedido
-- (a Clicksi se le cobra). `postventa_item_id` enlaza el registro con la solicitud de Cambios y reembolsos cuando lo crea el sistema al pasar la
-- solicitud a «No se retira aprobado por Administración»; el índice único evita registrar dos veces la misma solicitud.
-- Se puede correr dos veces. Reversa: supabase/rollbacks/1210_rollback.sql

alter table wms_diferencias drop constraint if exists wms_diferencias_origen_check;
alter table wms_diferencias add constraint wms_diferencias_origen_check
  check (origen in ('recepcion', 'despacho', 'devolucion', 'muestra', 'perdida', 'vencido', 'uso_interno', 'otro', 'reembolso_sin_retiro'));
alter table wms_diferencias drop constraint if exists wms_diferencias_motivo_check;
alter table wms_diferencias add constraint wms_diferencias_motivo_check
  check (motivo in ('lote_parcial', 'faltante', 'danado', 'de_mas', 'cambiado', 'vencido', 'uso_interno', 'otro', 'sin_retiro'));

alter table wms_diferencias add column if not exists postventa_item_id text check (postventa_item_id is null or length(postventa_item_id) <= 60);
comment on column wms_diferencias.postventa_item_id is 'Solicitud de Cambios y reembolsos (mon_postventa.item_id) que originó este registro de reembolso sin retiro; null si se registró a mano.';
create unique index if not exists wms_diferencias_postventa_unico on wms_diferencias (postventa_item_id) where postventa_item_id is not null and anulado_en is null;

-- Revisión: debe decir «ok» en las tres.
select
  (select count(*) = 1 from pg_constraint where conname = 'wms_diferencias_origen_check' and pg_get_constraintdef(oid) like '%reembolso_sin_retiro%') as origen_ok,
  (select count(*) = 1 from pg_constraint where conname = 'wms_diferencias_motivo_check' and pg_get_constraintdef(oid) like '%sin_retiro%') as motivo_ok,
  (select count(*) = 1 from information_schema.columns where table_name = 'wms_diferencias' and column_name = 'postventa_item_id') as columna_ok;
