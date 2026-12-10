-- Cambios y reembolsos en los dos sentidos y permisos de los asesores (10 dic 2026, pedido de Jhokser). Va después de la 1013.
--
-- 1. `monday_valores`: lo último que se vio en Monday de cada solicitud (y qué archivos y actualizaciones ya se mandaron). Con eso la lectura sabe qué
--    cambió allá y lo trae sin deshacer lo hecho en el sistema. De la cuenta del reembolso solo guarda una huella, no el dato.
-- 2. Quien trabaja Pedidos de tienda (los asesores) puede crear cambios y reembolsos: «Cambios y reembolsos» con edición para los roles y las
--    personas que modifican Pedidos de tienda. No cambia a quien ya tenga ese módulo puesto de otra forma, ni da los datos para reembolsar.
--
-- Se puede correr de nuevo sin efecto. Reversa: supabase/rollbacks/1014_rollback.sql

alter table mon_postventa add column if not exists monday_valores jsonb;

insert into permisos_rol (rol_id, modulo, solo_lectura)
select pr.rol_id, 'despacho-cambios', false
from permisos_rol pr
where pr.modulo = 'tienda-pedidos' and not pr.solo_lectura
on conflict (rol_id, modulo) do nothing;

insert into permisos_persona (perfil_id, modulo, nivel)
select pp.perfil_id, 'despacho-cambios', 'edicion'
from permisos_persona pp
where pp.modulo = 'tienda-pedidos' and pp.nivel = 'edicion'
on conflict (perfil_id, modulo) do nothing;

notify pgrst, 'reload schema';
