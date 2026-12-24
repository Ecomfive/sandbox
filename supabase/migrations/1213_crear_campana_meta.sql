-- Test productos › Por lanzar › «Crear en Meta (en pausa)» (24 dic 2026, pedido de Hernán). Dos columnas en los tests, ninguna tabla nueva:
--   * meta_lanzamiento: lo que ya se creó en Meta (videos, creativos, campaña), para seguir donde iba sin duplicar.
--   * meta_lanzando_en: el candado mientras se crea.
-- No toca ningún dato. Se puede correr de nuevo sin efecto. Reversa: supabase/rollbacks/1213_rollback.sql

alter table wms_productos_test
  add column if not exists meta_lanzamiento jsonb,
  add column if not exists meta_lanzando_en timestamptz;

notify pgrst, 'reload schema';

-- Revisión: debe decir «1213 lista: 2 columnas».
select case
  when (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'wms_productos_test' and column_name in ('meta_lanzamiento', 'meta_lanzando_en')) = 2
  then '1213 lista: 2 columnas'
  else '1213 INCOMPLETA'
end as resultado;
