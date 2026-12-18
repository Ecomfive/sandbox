-- Aviso de días festivos: suma Costa Rica (CR) a los países permitidos (17 dic 2026). Se puede correr más de una vez. Reversa: supabase/rollbacks/1039_rollback.sql
alter table perfiles drop constraint if exists perfiles_festivos_pais_check;
alter table perfiles add constraint perfiles_festivos_pais_check check (festivos_pais is null or festivos_pais in ('PA', 'VE', 'CL', 'CR'));
alter table festivos_envios drop constraint if exists festivos_envios_pais_check;
alter table festivos_envios add constraint festivos_envios_pais_check check (pais in ('PA', 'VE', 'CL', 'CR'));
notify pgrst, 'reload schema';
