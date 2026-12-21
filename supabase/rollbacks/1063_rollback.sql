-- Reversa de 1063: la función de seguimiento vuelve a la de la 1060 (corre supabase/rollbacks/1060_rollback.sql no: ese deja la de la 1051; para la 1060 vuelve a correr 1060_dropi_alertas_ajustadas.sql).
drop trigger if exists dropi_orden_lineas_cuidar_cantidad on dropi_orden_lineas;
drop function if exists dropi_orden_lineas_cuidar_cantidad();
drop function if exists dropi_ordenes_sin_detalle(uuid, date, date, integer);
-- Las cantidades leídas se conservan. Si se quieren quitar también (no hace falta):
-- alter table dropi_orden_lineas drop column if exists cantidad_leida, drop column if exists precio_proveedor;
-- drop table if exists dropi_orden_montos;
notify pgrst, 'reload schema';
