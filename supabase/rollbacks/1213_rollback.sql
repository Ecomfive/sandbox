-- Reversa de 1213_crear_campana_meta.sql. Las campañas ya creadas en Meta no se tocan; se pierde el avance de las que quedaron a medias.
alter table wms_productos_test
  drop column if exists meta_lanzamiento,
  drop column if exists meta_lanzando_en;
