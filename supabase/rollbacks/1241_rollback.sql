-- Reversa de la 1241: `fin_estado_migraciones` vuelve a como la dejó la 0954 (marca en falso los checks armados con una lista).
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
        where c.conname = r->>'nombre' and position(quote_literal(r->>'extra') in pg_get_constraintdef(c.oid)) > 0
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
drop function if exists fin_check_permite(text, text);
notify pgrst, 'reload schema';
