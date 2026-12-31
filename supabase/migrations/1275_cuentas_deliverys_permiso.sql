-- 1275 · Envíos Delivery › Cuentas de repartidores con permiso propio (31 dic 2026, pedido de María José: Yiletsi es Despacho, trabaja directo con los
-- deliverys y tiene que crear y corregir sus cuentas). Nuevo módulo `despacho-ciudad-cuentas` («Envíos Delivery: cuentas de los deliverys»): crear,
-- clave nueva, editar y desactivar. «Cobro en la app» y los mensajes siguen siendo solo de administradores. Se le da en edición solo a Yiletsi Farrera.
-- Sin tablas nuevas. Se puede correr más de una vez. Reversa: supabase/rollbacks/1275_rollback.sql

insert into permisos_persona (perfil_id, modulo, nivel)
select p.id, 'despacho-ciudad-cuentas', 'edicion' from perfiles p
where p.nombre = 'Yiletsi Farrera'
  and not exists (select 1 from permisos_persona q where q.perfil_id = p.id and q.modulo = 'despacho-ciudad-cuentas');

-- Al rol Admin también (ya lo ve por ser administrador; así la revisión de «Estado del sistema», que busca el módulo en los roles, lo da por corrido).
insert into permisos_rol (rol_id, modulo, solo_lectura)
select r.id, 'despacho-ciudad-cuentas', false from roles r
where r.nombre = 'Admin' and not exists (select 1 from permisos_rol q where q.rol_id = r.id and q.modulo = 'despacho-ciudad-cuentas');

notify pgrst, 'reload schema';

select 'quedó: cuentas de los deliverys con permiso propio' as resultado,
  (select count(*) from permisos_persona q join perfiles p on p.id = q.perfil_id where q.modulo = 'despacho-ciudad-cuentas' and q.nivel = 'edicion' and p.nombre = 'Yiletsi Farrera') as yiletsi_1,
  (select count(*) from permisos_persona where modulo = 'despacho-ciudad-cuentas') as personas_con_el_permiso,
  (select count(*) from permisos_rol where modulo = 'despacho-ciudad-cuentas') as roles_admin;
