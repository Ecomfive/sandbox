-- Reversa de 1052_dropi_cierre_de_mes.sql. Ojo: borra las marcas de cierre y los cierres guardados.
drop function if exists dropi_cierre_tardios(uuid, date);
drop function if exists dropi_cerrar_mes(uuid, date, uuid, numeric, jsonb);
drop function if exists dropi_cierre_previo(uuid, date);
drop table if exists dropi_cierres;
drop trigger if exists ordenes_cierre_inmutable on ordenes;
drop function if exists ordenes_cierre_inmutable();
alter table ordenes drop column if exists cierre_mes;
notify pgrst, 'reload schema';
