-- Reversa de 1048_dropi_orden_lineas.sql: quita las líneas de cada orden de Dropi y la función de costos por mes.
drop function if exists dropi_costos_lineas_mes(uuid, date, date);
drop table if exists dropi_orden_lineas;
delete from permisos_rol where modulo = 'pedidos-dropi-costos';
delete from permisos_persona where modulo = 'pedidos-dropi-costos';
notify pgrst, 'reload schema';
