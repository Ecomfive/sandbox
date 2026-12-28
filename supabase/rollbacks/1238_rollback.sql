-- Reversa de 1238: deja de leer el tablero de Jonathan Jimenez. Lo que ya se guardó de él en `mon_despachos` y las entregas que se asignaron a los pedidos se quedan.
delete from mon_tableros_extra where tablero_id = '18420058593';
notify pgrst, 'reload schema';
