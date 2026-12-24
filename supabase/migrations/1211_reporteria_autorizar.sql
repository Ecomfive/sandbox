-- Reportería de pedidos: quién autoriza cambiar un pedido cerrado (23 dic 2026, pedido de María José: ella, Maryelis Torres, Gabriela y Carmen Delgado, y
-- nadie más; ser administrador ya no alcanza). No quita permisos a nadie.
-- 1) Permiso propio `tienda-reporteria-autorizar` a María José Aponte y Maryelis Torres, si ya tienen cuenta activa. Gabriela se da a mano en
--    Usuarios y roles › Permisos propios («Reportería: autorizar cambios de pedidos cerrados»), porque falta su apellido.
-- 2) Dos roles para las cuentas nuevas: «Seguimiento de tiendas» (Reportería con edición + autorizar) y «Conciliación de tiendas» (acreditar + autorizar).
-- Se puede correr de nuevo sin efecto. Reversa: supabase/rollbacks/1211_rollback.sql

insert into permisos_persona (perfil_id, modulo, nivel)
select id, 'tienda-reporteria-autorizar', 'edicion' from perfiles
where activo and (nombre ilike 'Mar_a Jos_ Aponte' or nombre ilike 'Maryelis Torres')
on conflict (perfil_id, modulo) do nothing;

insert into roles (nombre, descripcion)
select v.nombre, v.descripcion from (values
  ('Seguimiento de tiendas', 'Reportería de pedidos: edita con motivo, pide observaciones y autoriza cambios de pedidos cerrados que pidió otra persona.'),
  ('Conciliación de tiendas', 'Reportería de pedidos › Cobros: acredita los pagos y autoriza cambios de pedidos cerrados.')
) v(nombre, descripcion)
where not exists (select 1 from roles r where r.nombre = v.nombre);

insert into permisos_rol (rol_id, modulo, solo_lectura)
select r.id, v.modulo, false
from (values
  ('Seguimiento de tiendas', 'tienda-reporteria'),
  ('Seguimiento de tiendas', 'tienda-reporteria-autorizar'),
  ('Conciliación de tiendas', 'tienda-reporteria-acreditar'),
  ('Conciliación de tiendas', 'tienda-reporteria-autorizar')
) v(rol, modulo) join roles r on r.nombre = v.rol
on conflict (rol_id, modulo) do nothing;

notify pgrst, 'reload schema';

-- Revisión: deben salir María José (y Maryelis, si ya tiene cuenta) y los dos roles.
select p.nombre as quien, pp.modulo, pp.nivel from permisos_persona pp join perfiles p on p.id = pp.perfil_id where pp.modulo like 'tienda-reporteria%'
union all
select 'Rol: ' || r.nombre, pr.modulo, case when pr.solo_lectura then 'lectura' else 'edicion' end
from permisos_rol pr join roles r on r.id = pr.rol_id where pr.modulo like 'tienda-reporteria%'
order by 1, 2;
