-- Reversa de 1282_precio_lista_de_linea.sql: la ficha vuelve a mostrar el precio con el descuento repartido.
alter table ven_orden_lineas drop column if exists precio_lista;
