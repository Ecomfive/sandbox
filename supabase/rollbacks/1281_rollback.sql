-- Reversa de 1281_espacios_candado.sql: sin la cabecera `x-espacio` se vuelve a consultar con el rol de servicio (ve todos los espacios), como en la 1208.
create or replace function espacio_pre_peticion() returns void
language plpgsql as $$
declare
  v text := nullif(current_setting('request.headers', true), '')::json ->> 'x-espacio';
begin
  if current_user <> 'service_role' or v is null then return; end if;
  if v !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Espacio no válido.' using errcode = '22023';
  end if;
  perform set_config('app.espacio', v, true);
  perform set_config('role', 'app_espacio', true);
end $$;
drop function if exists espacio_sin_cabecera();
notify pgrst, 'reload schema';
