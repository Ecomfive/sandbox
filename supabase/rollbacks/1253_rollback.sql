-- Reversa de 1253_fichas_despacho.sql (se pierde lo anotado en «Falta un paquete» y «Recibir producto»).
alter table mon_despachos drop constraint if exists mon_despachos_falta_paquete_check;
alter table mon_despachos drop constraint if exists mon_despachos_retiro_recibido_check;
alter table mon_despachos drop column if exists falta_paquete;
alter table mon_despachos drop column if exists falta_costo;
alter table mon_despachos drop column if exists falta_en;
alter table mon_despachos drop column if exists retiro_recibido;
alter table mon_despachos drop column if exists retiro_motivo;
alter table mon_despachos drop column if exists retiro_fotos;
alter table mon_despachos drop column if exists retiro_costo;
alter table mon_despachos drop column if exists retiro_en;
notify pgrst, 'reload schema';
select 'reversa 1253 hecha' as resultado,
  (select count(*) from information_schema.columns where table_name = 'mon_despachos' and column_name in ('falta_paquete', 'retiro_recibido')) as deben_ser_0;
