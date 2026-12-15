-- Deshace 1030 (revisión de videos del test).
alter table testing_videos
  drop column if exists revision,
  drop column if exists hallazgos,
  drop column if exists revisado_en,
  drop column if exists revision_error,
  drop column if exists revisado_por_nombre;
notify pgrst, 'reload schema';
