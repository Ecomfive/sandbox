-- Jornada de asesores: el horario de la coordinadora logística de Nuvo (14 dic 2026, pedido de Jhokser: es la asesora de Nuvo que no estaba en la lista, Diana Solarte).
-- De lunes a viernes de 8:00 a 18:00 con almuerzo a las 12:30 (hora de Venezuela, como los demás); sábado y domingo libres. Aproximado: se corrige en «Horarios y reglas».
-- No pisa lo que ya se haya escrito. Reversa: supabase/rollbacks/1025_rollback.sql
insert into jornada_horarios (usuario_id, ciclo, dia, entra, sale, almuerzo)
select a.usuario_id, 0, d.dia,
       case when d.dia < 5 then 480 end, case when d.dia < 5 then 1080 end, case when d.dia < 5 then 750 end
from jornada_asesores a
join perfiles p on p.id = a.usuario_id and p.nombre ilike 'Diana Solarte%'
cross join generate_series(0, 6) as d(dia)
on conflict (usuario_id, ciclo, dia) do nothing;

notify pgrst, 'reload schema';

-- Revisión: debe decir 7 días.
select p.nombre, count(*) as dias_cargados
from jornada_horarios h join perfiles p on p.id = h.usuario_id
where p.nombre ilike 'Diana Solarte%' group by p.nombre;
