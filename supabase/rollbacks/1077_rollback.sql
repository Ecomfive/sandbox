-- Reversa de 1077: devuelve los permisos que había y quita lo nuevo (se pierden observaciones, autorizaciones, cierres y prefacturas cargadas).
delete from permisos_rol where modulo in ('tienda-reporteria', 'tienda-reporteria-acreditar');
delete from permisos_persona where modulo in ('tienda-reporteria', 'tienda-reporteria-acreditar');
insert into permisos_rol (rol_id, modulo, solo_lectura)
  select b.id, 'tienda-reporteria', b.nivel = 'lectura' from rep_permisos_respaldo b join roles r on r.id = b.id where b.origen = 'rol'
  on conflict (rol_id, modulo) do nothing;
insert into permisos_persona (perfil_id, modulo, nivel)
  select b.id, 'tienda-reporteria', b.nivel from rep_permisos_respaldo b join perfiles p on p.id = b.id where b.origen = 'persona'
  on conflict (perfil_id, modulo) do nothing;
-- Los pedidos que congeló un cierre vuelven a moverse.
update ven_ordenes set congelada = false, congelada_motivo = null where cierre_mes is not null and congelada_motivo = cierre_mes;
drop table if exists rep_prefactura;
drop table if exists rep_cargas;
drop table if exists rep_autorizaciones;
drop table if exists rep_observaciones;
drop table if exists rep_permisos_respaldo;
alter table ven_orden_ediciones drop column if exists motivo, drop column if exists autorizado_por;
alter table ven_orden_lineas drop column if exists cantidad_vigente;
drop index if exists ven_ordenes_cierre;
alter table ven_ordenes
  drop column if exists acreditado_en, drop column if exists acreditado_banco, drop column if exists acreditado_referencia, drop column if exists acreditado_por,
  drop column if exists pago_anticipado_en, drop column if exists pago_anticipado_por,
  drop column if exists cierre_mes, drop column if exists cierre_en, drop column if exists cierre_por;
notify pgrst, 'reload schema';
