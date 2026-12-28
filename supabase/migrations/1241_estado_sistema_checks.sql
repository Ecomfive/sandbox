-- 1241 · Estado del sistema: deja de marcar en falso «sin correr» (28 dic 2026, pedido de Hernán).
-- `fin_estado_migraciones` (0954) buscaba el valor de un `check` entre comillas ('valor'). Un check armado con una lista (`'{mencion,…,sku_shopify}'::text[]`, como el de la 1070) lo guarda sin comillas
-- y la pantalla decía que faltaba aunque estuviera corrida. Ahora se reconocen las dos formas, siempre por el valor completo («pedir» no es «pedir_prueba»).
-- Solo lee el catálogo de la base: no cambia datos ni ningún check. Se puede correr más de una vez. Reversa: supabase/rollbacks/1241_rollback.sql.

-- ¿El texto de un check admite ese valor? Entre comillas o como elemento de una lista.
create or replace function fin_check_permite(p_def text, p_valor text) returns boolean
language sql immutable
set search_path = public
as $$
  select coalesce(p_valor, '') <> '' and (
    position(quote_literal(p_valor) in p_def) > 0
    or exists (
      select 1
      from regexp_matches(p_def, '''\{([^}]*)\}''', 'g') as m,
           unnest(string_to_array(m[1], ',')) as e
      where btrim(e, ' "') = p_valor
    )
  )
$$;
revoke all on function fin_check_permite(text, text) from public, anon, authenticated;
grant execute on function fin_check_permite(text, text) to service_role, app_espacio;

create or replace function fin_estado_migraciones(p_pruebas jsonb)
returns table (migracion text, ok boolean)
language plpgsql stable
set search_path = public
as $$
declare
  r jsonb;
  v_ok boolean;
begin
  for r in select * from jsonb_array_elements(coalesce(p_pruebas, '[]'::jsonb)) loop
    v_ok := case r->>'tipo'
      when 'tabla' then to_regclass('public.' || quote_ident(r->>'nombre')) is not null
      when 'vista' then to_regclass('public.' || quote_ident(r->>'nombre')) is not null
      when 'columna' then exists (
        select 1 from information_schema.columns c
        where c.table_schema = 'public' and c.table_name = r->>'nombre' and c.column_name = r->>'extra'
      )
      when 'funcion' then exists (
        select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = r->>'nombre'
      )
      when 'check' then exists (
        select 1 from pg_constraint c
        where c.conname = r->>'nombre' and fin_check_permite(pg_get_constraintdef(c.oid), r->>'extra')
      )
      when 'permiso' then exists (select 1 from permisos_rol pr where pr.modulo = r->>'nombre')
      else null
    end;
    migracion := r->>'migracion';
    ok := v_ok;
    return next;
  end loop;
end;
$$;
revoke all on function fin_estado_migraciones(jsonb) from public, anon, authenticated;
grant execute on function fin_estado_migraciones(jsonb) to service_role, app_espacio;

notify pgrst, 'reload schema';

-- Revisión (solo lee): «resultado» debe decir QUEDÓ. Las otras dos dicen si la 1042 y la 1070 están corridas de verdad.
select
  case when fin_check_permite('CHECK ((t = ANY (''{a,b_c}''::text[])))', 'b_c') and not fin_check_permite('CHECK ((t = ''pedir_prueba''::text))', 'pedir')
        and not has_function_privilege('anon', 'fin_check_permite(text, text)', 'EXECUTE') and not has_function_privilege('anon', 'fin_estado_migraciones(jsonb)', 'EXECUTE')
       then 'QUEDÓ' else 'FALTA ALGO' end as resultado,
  (select case when ok then 'corrida' else 'SIN CORRER' end from fin_estado_migraciones('[{"migracion":"1042","tipo":"check","nombre":"producto_mercado_decision_check","extra":"pedir"}]')) as "1042",
  (select case when ok then 'corrida' else 'SIN CORRER' end from fin_estado_migraciones('[{"migracion":"1070","tipo":"check","nombre":"notificaciones_usuario_tipo_check","extra":"sku_shopify"}]')) as "1070";
