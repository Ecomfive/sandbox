-- Reversa de 1049_dropi_pedidos_transportadora_seguimiento.sql.
drop table if exists dropi_orden_seguimiento;
alter table ordenes drop column if exists transportadora;
notify pgrst, 'reload schema';
