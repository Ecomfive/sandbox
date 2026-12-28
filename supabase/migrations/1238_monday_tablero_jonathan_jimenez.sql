-- Monday: el tablero de Jonathan Jimenez, un repartidor nuevo (28 dic 2026, aviso de las asesoras de Nuvo: el pedido #45969 salía ENTREGADO en Monday y el sistema lo
-- tenía «en camino», «Ni Monday ni Servientrega tienen registrado este pedido todavía»). El sistema solo lee el consolidado y los tableros que están en
-- `mon_tableros_extra`; el de Jonathan Jimenez (18420058593, espacio «Panamá» de Monday, con pedidos de Oferfy, Kenku y Nuvo desde el 18 dic) nunca se agregó, así que
-- ninguna entrega suya llegaba al sistema: los pedidos de ciudad que lleva se quedaban en camino hasta que una asesora los marcaba a mano.
-- La tarea `monday` lo lee entero (cursor en null) en su próxima pasada, de las que corren cada 30 minutos. Se puede correr más de una vez.
-- Reversa: supabase/rollbacks/1238_rollback.sql

-- Sin `on conflict`: desde la migración 1207 (espacios de trabajo) la llave de la tabla es (workspace_id, tablero_id) y `on conflict (tablero_id)` falla (42P10).
insert into mon_tableros_extra (tablero_id, nombre)
select '18420058593', 'Jonathan Jimenez'
where not exists (select 1 from mon_tableros_extra where tablero_id = '18420058593');

-- Si ya estaba (agregado a mano), que vuelva a leerse entero y esté activo.
update mon_tableros_extra set cursor_actualizado = null, activo = true where tablero_id = '18420058593';

notify pgrst, 'reload schema';

select 'quedó: tablero de Jonathan Jimenez' as resultado, nombre, clase, activo, cursor_actualizado is null as se_lee_entero
from mon_tableros_extra where tablero_id = '18420058593';
