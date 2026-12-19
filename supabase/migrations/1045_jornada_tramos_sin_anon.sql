-- Seguridad (revisión semanal del 19 dic 2026): la función de la Jornada de asesores (1023) quedó sin su `revoke`.
-- Hoy no devuelve nada a la clave pública (actividad_minutos tiene RLS sin políticas y la función no es security definer),
-- pero la regla desde la 0339 es que ninguna función de public la ejecuten anon ni authenticated; solo el servidor (service_role).

revoke all on function jornada_tramos(uuid[], timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function jornada_tramos(uuid[], timestamptz, timestamptz) to service_role;

notify pgrst, 'reload schema';

-- Revisión: debe decir QUEDÓ.
select case
  when not has_function_privilege('anon', 'jornada_tramos(uuid[], timestamptz, timestamptz)', 'EXECUTE')
   and not has_function_privilege('authenticated', 'jornada_tramos(uuid[], timestamptz, timestamptz)', 'EXECUTE')
   and has_function_privilege('service_role', 'jornada_tramos(uuid[], timestamptz, timestamptz)', 'EXECUTE')
  then 'QUEDÓ: jornada_tramos solo la ejecuta el servidor'
  else 'REVISAR: jornada_tramos sigue abierta o el servidor no la puede ejecutar'
end as resultado;
