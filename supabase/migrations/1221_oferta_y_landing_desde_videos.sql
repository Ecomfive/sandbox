-- Testing Lab: la oferta sale del costo en Alibaba y la landing sale de los videos elegidos (25 dic 2026, pedido de Hernán: que después de elegir el producto el
-- proceso siga solo). Solo columnas nuevas y opcionales; sin ellas las pantallas cargan igual y avisan qué falta.
--   wms_seleccion_productos.alibaba: el costo estimado en China (rango, el que se usa, anuncios que lo respaldan, cuándo y quién)
--   testing_videos.analisis: lo que dice cada video elegido (ángulo, promesa, público, transcripción), para escribir la landing
--   landings.guion: de qué ángulo y de cuántos videos salieron los textos de la landing

alter table wms_seleccion_productos add column if not exists alibaba jsonb;
alter table testing_videos add column if not exists analisis jsonb;
alter table landings add column if not exists guion jsonb;

notify pgrst, 'reload schema';

select case
  when (
    select count(*) from information_schema.columns
    where table_schema = 'public'
      and (table_name, column_name) in (('wms_seleccion_productos', 'alibaba'), ('testing_videos', 'analisis'), ('landings', 'guion'))
  ) = 3
  then '1221 lista: oferta desde Alibaba y landing desde los videos'
  else 'NO quedó: revisa el error de arriba'
end as resultado;
