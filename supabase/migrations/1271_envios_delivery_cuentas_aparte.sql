-- Envíos Delivery › Cuentas (31 dic 2026, pedido de María José).
-- 1. «Cuentas de repartidores» deja de ser solo de administradores: módulo `despacho-ciudad-cuentas` (crear cuentas, claves nuevas, desactivar y las
--    plantillas de WhatsApp). Lo reciben Yiletsi y quienes ya entraban (los que modifican Usuarios y roles): nadie pierde la pantalla.
-- 2. «Cobro en la app» (cuentas de banco, Yappy, QR y MiPOS) va aparte, módulo `despacho-ciudad-cobro`: solo María José. Ningún rol lo recibe.
-- 3. Deimibel: su registro suma sus demás fichas, así su única cuenta, su cierre y su pago toman todo lo que se le asigne.
-- 4. Gilberto Parra ya no trabaja aquí: queda inactivo. Sus pedidos y semanas de antes no se tocan.
-- Sin tablas nuevas. Se puede correr más de una vez.
-- Reversa: supabase/rollbacks/1271_rollback.sql

insert into permisos_rol (rol_id, modulo, solo_lectura)
select p.rol_id, 'despacho-ciudad-cuentas', false from permisos_rol p
where p.modulo = 'usuarios' and not p.solo_lectura
  and not exists (select 1 from permisos_rol q where q.rol_id = p.rol_id and q.modulo = 'despacho-ciudad-cuentas');

insert into permisos_persona (perfil_id, modulo, nivel)
select p.id, 'despacho-ciudad-cuentas', 'edicion' from perfiles p
where p.activo
  and (lower(btrim(p.nombre)) = 'yiletsi farrera'
       or exists (select 1 from permisos_persona u where u.perfil_id = p.id and u.modulo = 'usuarios' and u.nivel = 'edicion'))
  and not exists (select 1 from permisos_persona x where x.perfil_id = p.id and x.modulo = 'despacho-ciudad-cuentas');

insert into permisos_persona (perfil_id, modulo, nivel)
select p.id, 'despacho-ciudad-cobro', 'edicion' from perfiles p
where p.activo and lower(btrim(p.nombre)) in ('maría josé aponte', 'maria jose aponte', 'maría jose aponte', 'maria josé aponte')
  and not exists (select 1 from permisos_persona x where x.perfil_id = p.id and x.modulo = 'despacho-ciudad-cobro');

update despacho_deliverys d
set couriers = d.couriers || array(
      select n from unnest(array['DEIMIBEL ZONA 1 Y 2', 'DEIMIBEL ZONA 4', 'DEIMIBEL CHORRERA', 'DEIMIBEL ARRAIJÁN']) as n
      where not (n = any (d.couriers))),
    actualizado_en = now()
where 'DEIMIBEL CIUDAD' = any (d.couriers)
  and not (d.couriers @> array['DEIMIBEL ZONA 1 Y 2', 'DEIMIBEL ZONA 4', 'DEIMIBEL CHORRERA', 'DEIMIBEL ARRAIJÁN']);

update despacho_deliverys set activo = false, actualizado_en = now()
where activo and 'GILBERTO PARRA' = any (couriers);

notify pgrst, 'reload schema';

-- Revisión: quién quedó con cada permiso, las 7 fichas de Deimibel y Gilberto inactivo.
select 'quedó: Cuentas, rol ' || r.nombre as que, case when p.solo_lectura then 'lectura' else 'edicion' end as valor
  from permisos_rol p join roles r on r.id = p.rol_id where p.modulo = 'despacho-ciudad-cuentas'
union all select 'quedó: Cuentas, ' || coalesce(f.nombre, '?'), p.nivel::text from permisos_persona p join perfiles f on f.id = p.perfil_id where p.modulo = 'despacho-ciudad-cuentas'
union all select 'quedó: Cobro en la app, ' || coalesce(f.nombre, '?'), p.nivel::text from permisos_persona p join perfiles f on f.id = p.perfil_id where p.modulo = 'despacho-ciudad-cobro'
union all select 'fichas de ' || nombre, array_to_string(couriers, ', ') from despacho_deliverys where 'DEIMIBEL CIUDAD' = any (couriers)
union all select nombre, case when activo then 'SIGUE ACTIVO' else 'inactivo' end from despacho_deliverys where 'GILBERTO PARRA' = any (couriers);
