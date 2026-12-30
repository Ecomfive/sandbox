-- Aviso en pantalla cuando la IA de iComfly se queda sin créditos (30 dic 2026, pedido de Jhokser): el bot de iComfly usa su propio proveedor de IA (DeepSeek) y, al acabarse el saldo,
-- deja de contestar y pasa los chats a «requerimiento humano». El sistema lo busca en los errores del bot y le avisa a Jhokser, en cualquier módulo, no solo en «Para ti».
-- Agrega el tipo de aviso «ia_icomfly» a `notificaciones_usuario` (mismo método de la 1070: conserva todos los tipos que ya tiene el check). Se puede correr de nuevo sin efecto. Reversa: supabase/rollbacks/1262_rollback.sql
do $$
declare
  r record;
  m text[];
  v text;
  valores text[] := array['mencion', 'proveedor', 'tarea', 'sin_stock', 'whatsapp', 'remision', 'cierre', 'llegada', 'adelanto', 'seguridad', 'novedad', 'sku_shopify', 'ia_icomfly'];
begin
  for r in
    select c.conname, pg_get_constraintdef(c.oid) as def from pg_constraint c
    where c.conrelid = 'public.notificaciones_usuario'::regclass and c.contype = 'c' and pg_get_constraintdef(c.oid) ilike '%tipo%'
  loop
    for m in select regexp_matches(r.def, '''([^'']+)''', 'g') loop
      foreach v in array (case when left(m[1], 1) = '{' then string_to_array(btrim(m[1], '{}'), ',') else array[m[1]] end) loop
        v := btrim(v, ' "');
        if v <> '' and not (v = any (valores)) then
          valores := valores || v;
        end if;
      end loop;
    end loop;
    execute format('alter table public.notificaciones_usuario drop constraint %I', r.conname);
  end loop;
  execute format('alter table public.notificaciones_usuario add constraint notificaciones_usuario_tipo_check check (tipo = any (%L::text[])) not valid', valores);
end $$;

notify pgrst, 'reload schema';

-- Revisión (solo lee): lo esperado es «tipo_permitido = true».
select (select pg_get_constraintdef(oid) ilike '%ia_icomfly%' from pg_constraint where conname = 'notificaciones_usuario_tipo_check') as tipo_permitido;
