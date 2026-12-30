-- Reversa de 1263_prepublicacion.sql: se pierden los precios, fotos y datos preparados en Prepublicación (lo ya publicado no cambia).
drop table if exists prepublicaciones_precios;
drop table if exists prepublicaciones;
delete from permisos_rol where modulo = 'prepublicacion';
delete from permisos_persona where modulo = 'prepublicacion';
notify pgrst, 'reload schema';
