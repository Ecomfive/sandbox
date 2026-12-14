-- Reversa de 1025_jornada_coordinadora_nuvo.sql: quita el horario cargado a Diana Solarte (ciclo 0).
delete from jornada_horarios where ciclo = 0 and usuario_id in (select id from perfiles where nombre ilike 'Diana Solarte%');
notify pgrst, 'reload schema';
