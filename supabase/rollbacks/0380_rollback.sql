-- Reversa de 0380 (variantes y observaciones en Mercancía existente). Se pierden las cantidades por variante (queda el total) y las observaciones.
drop table if exists tienda_cuanto_hay_mensajes;
alter table tienda_cuanto_hay drop column if exists cantidades;
notify pgrst, 'reload schema';
