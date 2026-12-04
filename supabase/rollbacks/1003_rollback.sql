-- Reversa de 1003 (llamadas del panel del repartidor). Borra el registro de llamadas.
drop table if exists despacho_llamadas;
notify pgrst, 'reload schema';
