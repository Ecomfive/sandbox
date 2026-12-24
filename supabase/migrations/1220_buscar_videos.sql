-- Selección › «Buscar 10 videos» (24 dic 2026, Hernán: que el sistema busque solo los videos del producto elegido, en Ads Library o en TikTok).
-- La extensión lee las búsquedas y el servidor baja y revisa los videos uno por uno, aunque se cierre la página. Aquí queda la búsqueda de cada
-- producto: con qué palabras se buscó, los videos que faltan por revisar y qué pasó con cada uno. Es una columna nueva en una tabla que ya
-- existe (sin tablas nuevas). Se puede repetir.

alter table wms_seleccion_productos add column if not exists videos_busqueda jsonb;

notify pgrst, 'reload schema';

-- Revisión: `columna_ok` debe decir «true».
select
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'wms_seleccion_productos' and column_name = 'videos_busqueda') as columna_ok,
  (select count(*) from wms_seleccion_productos where estado = 'seleccionado') as productos_seleccionados;
