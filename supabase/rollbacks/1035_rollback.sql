-- Reversa de 1035_diferencias_bodega.sql. Los archivos del almacén «wms-diferencias» se borran a mano desde Storage.
drop table if exists wms_diferencias;
drop sequence if exists wms_diferencias_numero_seq;
notify pgrst, 'reload schema';
