-- Reversa de 1075_despacho_pistoleo.sql: quita las lecturas de la pistola y el módulo `despacho`.
delete from permisos_persona where modulo = 'despacho';
delete from permisos_rol where modulo = 'despacho';
drop table if exists despacho_pistoleo;
notify pgrst, 'reload schema';
