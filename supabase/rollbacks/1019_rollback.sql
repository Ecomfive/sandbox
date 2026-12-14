-- Reversa de 1019_testing_automatico.sql: quita el cupo del mes y las columnas de la lectura automática de Meta.
-- Las métricas que el sistema ya escribió en los tests se quedan (son las mismas columnas de siempre).
drop table if exists testing_topes;
alter table wms_productos_test
  drop column if exists meta_campana_id,
  drop column if exists meta_leido_en,
  drop column if exists meta_error,
  drop column if exists decidido_automatico_en;
