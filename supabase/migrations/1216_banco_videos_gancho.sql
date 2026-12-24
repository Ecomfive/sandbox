-- Banco de videos de Selección: el gancho de cada video (23 dic 2026, pedido de Jhokser: que el banco recomiende los ganchos que venden en el tipo de producto).
-- La revisión con IA (Gemini mira el video entero) ahora también dice cuál es el gancho de los primeros segundos, en la lista de Anuncios Meta (`TIPOS_GANCHO`):
--   gancho_tipo: pregunta, problema o dolor, resultado o transformación, dato o cifra, testimonio, oferta o precio, curiosidad o intriga, demostración, autoridad o experto, otro
--   gancho_texto: lo que se ve o se dice en esos segundos, corto

alter table testing_videos
  add column if not exists gancho_tipo text,
  add column if not exists gancho_texto text;

notify pgrst, 'reload schema';

select case
  when exists (select 1 from information_schema.columns where table_name = 'testing_videos' and column_name = 'gancho_tipo')
    and exists (select 1 from information_schema.columns where table_name = 'testing_videos' and column_name = 'gancho_texto')
  then '1216 lista: gancho de los videos del banco'
  else 'NO quedó: revisa el error de arriba'
end as resultado;
