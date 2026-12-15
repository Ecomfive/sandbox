-- Deshace 1022 (banco de videos). Los archivos del bucket testing-videos se borran aparte desde Storage antes de quitar el bucket.
drop table if exists testing_videos;
alter table wms_seleccion_productos
  drop column if exists ads_anunciantes,
  drop column if exists ads_dias_max,
  drop column if exists ads_resultados,
  drop column if exists ads_leido_en;
notify pgrst, 'reload schema';
select case when to_regclass('testing_videos') is null then '1022 deshecha' else 'NO se deshizo' end as resultado;
