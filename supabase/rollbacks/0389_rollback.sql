-- Reversa de 0389 (ventas de Drop por cliente). Las ventas por producto (`plataforma_ventas_diarias`) no se tocan.
drop table if exists drop_ventas_clientes;
notify pgrst, 'reload schema';
