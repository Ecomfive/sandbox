-- Reversa de 1050_dropi_tablas_sin_acceso_publico.sql: devuelve el permiso de tabla por defecto de Supabase (el RLS sigue protegiendo las filas).
grant all on table dropi_orden_lineas to anon, authenticated;
grant all on table dropi_orden_seguimiento to anon, authenticated;
notify pgrst, 'reload schema';
