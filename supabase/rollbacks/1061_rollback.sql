-- Reversa de 1061_dropi_unidades_y_vinculos.sql: devuelve las publicaciones que ya existían a como estaban y deja sin producto las que trajo la 1061.
-- (Las publicaciones nuevas no se borran —ninguna publicación se elimina—: quedan archivadas, sin producto y con 1 unidad.)
update dropi_publicaciones p
set sku_maestro_id = r.sku_maestro_id_antes, unidades_publicacion = coalesce(r.unidades_antes, 1), actualizado_en = now()
from respaldo_dropi_unidades_vinculos_1061 r
where r.publicacion_id = p.id;

-- La columna y la tabla de respaldo se quitan cuando ya no hacen falta (el código sigue funcionando sin la columna).
-- alter table dropi_publicaciones drop column if exists unidades_publicacion;
-- drop table if exists respaldo_dropi_unidades_vinculos_1061;
notify pgrst, 'reload schema';
