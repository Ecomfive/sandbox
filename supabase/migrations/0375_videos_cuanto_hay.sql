-- Videos reales en Comunicación despacho › Cuánto hay (30 nov 2026, pedido de Hernán): además de fotos, despacho puede subir videos del producto
-- (MP4, MOV o WebM, revisados por su contenido) de hasta 50 MB cada uno. Van en el mismo almacén privado y la misma tabla que las fotos:
--   * `tienda_cuanto_hay_fotos.es_video`: si el archivo es un video (se muestra con su reproductor).
--   * El almacén `cuanto-hay-fotos` pasa de 15 MB a 50 MB por archivo (las fotos siguen con su tope de 15 MB en la pantalla).
-- Se puede correr de nuevo. Reversa: supabase/rollbacks/0375_rollback.sql

alter table tienda_cuanto_hay_fotos add column if not exists es_video boolean not null default false;
update storage.buckets set file_size_limit = 52428800 where id = 'cuanto-hay-fotos';

notify pgrst, 'reload schema';

-- Revisión: las dos filas deben decir «sí».
select 'columna es_video' as que, case when exists (select 1 from information_schema.columns where table_name = 'tienda_cuanto_hay_fotos' and column_name = 'es_video') then 'sí' else 'NO' end as quedo
union all
select 'almacén de 50 MB', case when (select file_size_limit from storage.buckets where id = 'cuanto-hay-fotos') = 52428800 then 'sí' else 'NO' end;
