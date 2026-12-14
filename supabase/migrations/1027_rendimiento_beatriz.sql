-- Rendimiento para quien supervisa la jornada de los asesores (14 dic 2026, pedido de Jhokser: Beatriz abría Rendimiento y el sistema la mandaba a Pedidos).
-- Rendimiento era solo de administradores. Ahora lo abre también quien tiene el permiso «rendimiento» y el de la Jornada de asesores, pero ve SOLO a los asesores de la jornada de sus
-- tiendas (código: `alcanceDeRendimiento`). Aquí se le da a Beatriz el permiso «rendimiento» en solo lectura (el de la jornada ya lo tiene). Se puede quitar o cambiar en Usuarios y roles.
-- Se puede correr más de una vez. Reversa: supabase/rollbacks/1027_rollback.sql
insert into permisos_persona (perfil_id, modulo, nivel)
select id, 'rendimiento', 'lectura' from perfiles
where nombre ilike 'Beatriz%' and activo
on conflict (perfil_id, modulo) do nothing;

notify pgrst, 'reload schema';

-- Revisión: debe salir Beatriz con «rendimiento · lectura» y «tienda-jornada».
select p.nombre, pp.modulo, pp.nivel
from permisos_persona pp join perfiles p on p.id = pp.perfil_id
where p.nombre ilike 'Beatriz%' and pp.modulo in ('rendimiento', 'tienda-jornada') order by p.nombre, pp.modulo;
