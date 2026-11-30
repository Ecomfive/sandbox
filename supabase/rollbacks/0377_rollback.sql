-- Reversa de 0377 (rol «Asesora de tienda»). Antes, pasar a otro rol a quien lo tenga.
delete from permisos_rol where rol_id in (select id from roles where nombre = 'Asesora de tienda');
delete from roles where nombre = 'Asesora de tienda';
notify pgrst, 'reload schema';
