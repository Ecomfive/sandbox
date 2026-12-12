-- Reversa de 0391_motivos_anulacion.sql: quita la tabla de motivos de anulación propios (los pedidos que ya llevan una etiqueta MOT-… la conservan en Shopify).
drop table if exists tienda_motivos_anulacion;
notify pgrst, 'reload schema';
