-- Jornada de asesores: un horario nuevo que empieza en una fecha (14 dic 2026, pedido de Jhokser: la rotación de Nuvo empezó el lunes 14 dic; antes de esa fecha el horario era de 8 a 6).
-- 1) `jornada_asesores.cambio_desde`: desde qué día rige el horario actual del asesor (sin fecha = siempre). Los días anteriores se miden con el «horario anterior».
-- 2) `jornada_horarios.ciclo` admite 2 = el horario anterior al cambio (por día de la semana).
-- 3) Datos: Amarilis y Paola cambian el lunes 14 dic 2026; antes de esa fecha trabajaban de lunes a viernes de 8:00 a 18:00 con almuerzo a las 12:30 (hora de Venezuela; aproximado, se corrige en la pantalla).
-- Se puede correr más de una vez. Reversa: supabase/rollbacks/1026_rollback.sql

alter table jornada_asesores add column if not exists cambio_desde date;
alter table jornada_horarios drop constraint if exists jornada_horarios_ciclo_check;
alter table jornada_horarios add constraint jornada_horarios_ciclo_check check (ciclo in (0, 1, 2));

update jornada_asesores a set cambio_desde = date '2026-12-14'
from perfiles p
where p.id = a.usuario_id and (p.nombre ilike 'Amarilis%' or p.nombre ilike 'Paola%') and a.cambio_desde is null;

insert into jornada_horarios (usuario_id, ciclo, dia, entra, sale, almuerzo)
select a.usuario_id, 2, d.dia,
       case when d.dia < 5 then 480 end, case when d.dia < 5 then 1080 end, case when d.dia < 5 then 750 end
from jornada_asesores a
join perfiles p on p.id = a.usuario_id and (p.nombre ilike 'Amarilis%' or p.nombre ilike 'Paola%')
cross join generate_series(0, 6) as d(dia)
on conflict (usuario_id, ciclo, dia) do nothing;

notify pgrst, 'reload schema';

-- Revisión: Amarilis y Paola deben tener el cambio el 2026-12-14 y 7 días del horario anterior.
select p.nombre, a.cambio_desde, (select count(*) from jornada_horarios h where h.usuario_id = a.usuario_id and h.ciclo = 2) as dias_del_horario_anterior
from jornada_asesores a join perfiles p on p.id = a.usuario_id
where p.nombre ilike 'Amarilis%' or p.nombre ilike 'Paola%';
