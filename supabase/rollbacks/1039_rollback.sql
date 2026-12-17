-- Reversa de la 1039: quita Costa Rica del aviso de días festivos (antes hay que dejar sin país a quien tenga CR).
update perfiles set festivos_pais = null where festivos_pais = 'CR';
delete from festivos_envios where pais = 'CR';
alter table perfiles drop constraint if exists perfiles_festivos_pais_check;
alter table perfiles add constraint perfiles_festivos_pais_check check (festivos_pais is null or festivos_pais in ('PA', 'VE', 'CL'));
alter table festivos_envios drop constraint if exists festivos_envios_pais_check;
alter table festivos_envios add constraint festivos_envios_pais_check check (pais in ('PA', 'VE', 'CL'));
notify pgrst, 'reload schema';
