-- Reversa de 0384 (cambios de producto). Borra los pedidos de cambio; las solicitudes de Cambios y reembolsos que crearon y los movimientos de
-- inventario quedan como estaban.
drop table if exists ven_cambios;
notify pgrst, 'reload schema';
