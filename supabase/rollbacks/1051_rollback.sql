-- Reversa de 1051_dropi_seguimiento_guias.sql.
drop function if exists dropi_seguimiento_guias(uuid, date, date);
alter table dropi_orden_seguimiento drop column if exists reclamo;
alter table dropi_orden_seguimiento drop column if exists cierre_mes;
notify pgrst, 'reload schema';
