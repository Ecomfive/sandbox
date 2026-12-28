-- Reversa de 1235: quita el Generador de videos. Los videos que ya pasaron al banco de un producto se quitan de ese banco (sus archivos quedan en Storage);
-- el bucket «generador-videos» se vacía y se borra a mano desde Supabase › Storage.
delete from permisos_rol where modulo = 'generador-videos';
delete from permisos_persona where modulo = 'generador-videos';
delete from testing_videos where origen = 'propio';
alter table testing_videos drop constraint if exists testing_videos_origen_check;
alter table testing_videos add constraint testing_videos_origen_check check (origen in ('ads_library', 'tiktok'));
drop table if exists gv_trabajos;
drop table if exists gv_videos;
drop table if exists gv_pedidos;
drop table if exists gv_reglas;
drop table if exists gv_estilos;
drop table if exists gv_ajustes;
notify pgrst, 'reload schema';
