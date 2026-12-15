-- Reversa de 1026_jornada_cambio_de_horario.sql.
delete from jornada_horarios where ciclo = 2;
alter table jornada_horarios drop constraint if exists jornada_horarios_ciclo_check;
alter table jornada_horarios add constraint jornada_horarios_ciclo_check check (ciclo in (0, 1));
alter table jornada_asesores drop column if exists cambio_desde;
notify pgrst, 'reload schema';
