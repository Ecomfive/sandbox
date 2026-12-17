-- Reversa de la 1038: quita el aviso de días festivos.
drop table if exists festivos_envios;
alter table perfiles drop column if exists festivos_pais;
notify pgrst, 'reload schema';
