-- Reversa de 0994_ia_confirma_por_tienda.sql: la confirmación con IA vuelve a ser solo del país.
alter table tiendas drop column if exists ia_confirma_en;
alter table tiendas drop column if exists ia_confirma_por;
alter table tiendas drop column if exists ia_confirma;
notify pgrst, 'reload schema';
