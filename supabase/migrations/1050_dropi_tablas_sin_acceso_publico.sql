-- Pedidos Dropi (19 dic 2026): las tablas nuevas de las migraciones 1048 y 1049 solo las toca el servidor (clave de servicio).
-- Ya estaban protegidas por RLS sin políticas (la clave pública no lee ninguna fila), pero Supabase les da por defecto el permiso
-- de tabla a `anon` y `authenticated`; aquí se les quita para que la defensa no dependa de una sola capa. Se puede correr dos veces.
-- Reversa: supabase/rollbacks/1050_rollback.sql.

revoke all on table dropi_orden_lineas from anon, authenticated;
revoke all on table dropi_orden_seguimiento from anon, authenticated;
grant select, insert, update, delete on table dropi_orden_lineas to service_role;
grant select, insert, update, delete on table dropi_orden_seguimiento to service_role;

notify pgrst, 'reload schema';

-- Revisión: las dos deben dar false; el servidor sigue pudiendo (true).
select
  has_table_privilege('anon', 'dropi_orden_lineas', 'select') as lineas_anon,
  has_table_privilege('anon', 'dropi_orden_seguimiento', 'select') as seguimiento_anon,
  has_table_privilege('authenticated', 'dropi_orden_seguimiento', 'select') as seguimiento_autenticado,
  has_table_privilege('service_role', 'dropi_orden_seguimiento', 'select') as seguimiento_servidor;
