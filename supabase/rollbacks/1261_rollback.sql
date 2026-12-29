-- Reversa de 1261_seleccion_cruce_y_vendidos.sql (se pierde lo decidido con «Es otro producto» y la lista de vendidos sin registro).
drop table if exists testing_ya_vendidos;
alter table wms_seleccion_productos drop column if exists cruce;
notify pgrst, 'reload schema';
