-- Reversa de 1216: quita el gancho de los videos del banco (la revisión de apto / no apto no se toca).
alter table testing_videos drop column if exists gancho_tipo;
alter table testing_videos drop column if exists gancho_texto;
notify pgrst, 'reload schema';
