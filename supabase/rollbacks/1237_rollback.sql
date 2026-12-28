-- Reversa de 1237: quita el puente con la computadora. Lo que estaba haciendo una computadora se cierra y sus videos en cola vuelven a ser ideas, para que la
-- nube no los empiece sola (y cobre) al quitar la columna.
update gv_trabajos set estado = 'fallo', error = 'Se quitó la conexión con la computadora.', terminado_en = now() where hace = 'computadora' and estado = 'activo';
update gv_videos set estado = case when video_ruta is null then 'idea' else 'listo' end, paso = null, correccion = null where hace = 'computadora' and estado in ('en_cola', 'haciendose');
drop table if exists gv_computadoras;
alter table gv_trabajos drop column if exists pulso_en;
alter table gv_trabajos drop column if exists hace;
alter table gv_videos drop column if exists hace;
alter table gv_pedidos drop column if exists hace;
notify pgrst, 'reload schema';
