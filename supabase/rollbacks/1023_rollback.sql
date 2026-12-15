-- Reversa de 1023_jornada_asesores.sql. Borra los horarios, lo que se anotó y las reglas de la Jornada de asesores (no toca `actividad_minutos`).
drop function if exists jornada_tramos(uuid[], timestamptz, timestamptz);
drop table if exists jornada_horarios;
drop table if exists jornada_reportes;
drop table if exists jornada_reglas;
drop table if exists jornada_asesores;
delete from permisos_rol where modulo = 'tienda-jornada';
delete from permisos_persona where modulo = 'tienda-jornada';
notify pgrst, 'reload schema';
