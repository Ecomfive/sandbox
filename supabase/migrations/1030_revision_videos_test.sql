-- Banco de videos de Selección: revisión de cada video antes del test (15 dic 2026, pedido de Hernán).
-- Un video que se usa en un test de Panamá no puede nombrar un país o ciudad, mostrar un precio o una oferta, ni dar el contacto
-- o la marca de otra tienda. La IA (Gemini) mira el video entero y deja aquí lo que encontró; solo los aptos se eligen para el test.
--   revision: null = sin revisar · 'apto' · 'no_apto' · 'apto_a_mano' (alguien vio el video y lo dio por bueno pese a lo marcado)
--   hallazgos: [{ tipo: pais|precio|oferta|contacto|marca, texto, donde, segundo }]

alter table testing_videos
  add column if not exists revision text check (revision in ('apto', 'no_apto', 'apto_a_mano')),
  add column if not exists hallazgos jsonb,
  add column if not exists revisado_en timestamptz,
  add column if not exists revision_error text,
  add column if not exists revisado_por_nombre text;

notify pgrst, 'reload schema';

select case
  when exists (select 1 from information_schema.columns where table_name = 'testing_videos' and column_name = 'revision')
    and exists (select 1 from information_schema.columns where table_name = 'testing_videos' and column_name = 'hallazgos')
  then '1030 lista: revisión de videos del test'
  else 'NO quedó: revisa el error de arriba'
end as resultado;
