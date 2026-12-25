-- Reversa de 1221: quita el costo de Alibaba, el análisis de los videos y el ángulo de la landing (las ofertas y los textos ya escritos no se tocan).
alter table wms_seleccion_productos drop column if exists alibaba;
alter table testing_videos drop column if exists analisis;
alter table landings drop column if exists guion;
notify pgrst, 'reload schema';
