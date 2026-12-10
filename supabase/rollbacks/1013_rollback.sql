-- Reversa de 1013 · Cambios y reembolsos en Monday. Lo ya creado en Monday se queda allá; al quitar el vínculo, la lectura de Monday lo volvería a
-- traer como otra solicitud: archívalas en el tablero de Monday antes, o archiva el duplicado en el sistema.
drop index if exists mon_postventa_monday_id;
alter table mon_postventa drop column if exists monday_id;
alter table mon_postventa drop column if exists monday_intento_en;
alter table mon_postventa drop column if exists monday_error;
notify pgrst, 'reload schema';
