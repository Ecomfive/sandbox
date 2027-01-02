-- El candado de los espacios (2 ene 2027, revisión de seguridad): lo que llega a la base SIN decir de qué espacio es ya no ve los datos de todos.
-- Antes: sin la cabecera `x-espacio` (la variable MULTIESPACIO_ACTIVO borrada en Vercel, una versión vieja o de prueba que siga abierta, un script) la consulta iba con el rol
-- de servicio, que se salta las reglas: una persona de otro espacio habría visto lo de Ecomfive.
-- Ahora: sin cabecera se trabaja en el Espacio 1 CON las reglas puestas. Ecomfive sigue igual aunque la variable falte, y la gente de otro espacio queda afuera.
-- Lo único que ve todos los espacios es lo que el servidor pide a propósito con la cabecera `x-espacios-todos` (`createServiceClientGlobal`).
-- ORDEN: PRIMERO publicar el servidor que manda esa cabecera y DESPUÉS correr esto; al revés, los demás espacios dejan de abrir hasta que se publique (no se pierde nada).
-- Las dos cabeceras solo valen con la llave de servicio. El editor SQL de Supabase no pasa por aquí. Requiere la 1208. Reversa: supabase/rollbacks/1281_rollback.sql.
-- Sin la 1208 esta línea da error y no se corre nada más.
comment on function espacio_pre_peticion() is 'Antes de cada consulta de la app: pone el espacio y el rol que no se salta las reglas (1208 y 1281).';

/* Dónde trabaja lo que no dice su espacio: el Espacio 1 (Ecomfive). */
create or replace function espacio_sin_cabecera() returns uuid
language sql immutable as $$ select '00000000-0000-4000-8000-000000000001'::uuid $$;
grant execute on function espacio_sin_cabecera() to public;

create or replace function espacio_pre_peticion() returns void
language plpgsql as $$
declare
  cabeceras json := nullif(current_setting('request.headers', true), '')::json;
  v text := cabeceras ->> 'x-espacio';
begin
  if current_user <> 'service_role' then return; end if;
  if v is null then
    if cabeceras ->> 'x-espacios-todos' = '1' then return; end if;
    v := public.espacio_sin_cabecera()::text;
  end if;
  if v !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Espacio no válido.' using errcode = '22023';
  end if;
  perform set_config('app.espacio', v, true);
  perform set_config('role', 'app_espacio', true);
end $$;

notify pgrst, 'reload schema';

-- Revisión: las dos líneas deben decir «ok».
select 'sin espacio se trabaja solo en Ecomfive' as comprobacion, case when pg_get_functiondef('public.espacio_pre_peticion()'::regprocedure) like '%x-espacios-todos%' then 'ok' else 'FALTA' end as estado
union all
select 'se llama antes de cada consulta', case when exists (select 1 from pg_db_role_setting d, unnest(d.setconfig) s where s = 'pgrst.db_pre_request=public.espacio_pre_peticion') then 'ok' else 'FALTA' end;
