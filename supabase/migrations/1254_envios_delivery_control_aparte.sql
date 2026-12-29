-- Envíos Delivery › Cierres y Control de envíos con su propio permiso (29 dic 2026, pedido de María José al crear los usuarios de Despacho:
-- la auxiliar de despacho asigna el día, pistolea devoluciones y lleva cambios, pero no ve el efectivo de los cierres ni lo que se le paga a
-- cada delivery ni aprueba fallidos). Nuevo módulo `despacho-ciudad-control` («Envíos Delivery: cierres, pago semanal y fallidos»).
-- Para que nadie pierda nada, lo recibe con el mismo nivel todo rol y toda persona que hoy tiene Envíos Delivery.
-- Sin tablas nuevas. Se puede correr más de una vez.
-- Reversa: supabase/rollbacks/1254_rollback.sql

insert into permisos_rol (rol_id, modulo, solo_lectura)
select p.rol_id, 'despacho-ciudad-control', p.solo_lectura from permisos_rol p
where p.modulo = 'despacho-ciudad' and not exists (select 1 from permisos_rol q where q.rol_id = p.rol_id and q.modulo = 'despacho-ciudad-control');

insert into permisos_persona (perfil_id, modulo, nivel)
select p.perfil_id, 'despacho-ciudad-control', p.nivel from permisos_persona p
where p.modulo = 'despacho-ciudad' and not exists (select 1 from permisos_persona q where q.perfil_id = p.perfil_id and q.modulo = 'despacho-ciudad-control');

notify pgrst, 'reload schema';

-- Revisión: los dos números de cada par deben ser iguales.
select 'quedó: Cierres y Control de envíos con permiso propio' as resultado,
  (select count(*) from permisos_rol where modulo = 'despacho-ciudad') as roles_envios_delivery,
  (select count(*) from permisos_rol where modulo = 'despacho-ciudad-control') as roles_control,
  (select count(*) from permisos_persona where modulo = 'despacho-ciudad') as personas_envios_delivery,
  (select count(*) from permisos_persona where modulo = 'despacho-ciudad-control') as personas_control;
