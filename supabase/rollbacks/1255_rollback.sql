-- Reversa de 1255_recogido_y_avisos_delivery.sql (se pierden las respuestas al recoger y los avisos).
drop table if exists despacho_avisos;
alter table mon_despachos drop constraint if exists mon_despachos_recogido_check;
alter table mon_despachos drop column if exists recogido;
alter table mon_despachos drop column if exists recogido_motivo;
alter table mon_despachos drop column if exists recogido_foto;
alter table mon_despachos drop column if exists recogido_en;
notify pgrst, 'reload schema';
select 'reversa 1255 hecha' as resultado, (case when to_regclass('despacho_avisos') is null then 0 else 1 end) as debe_ser_0;
