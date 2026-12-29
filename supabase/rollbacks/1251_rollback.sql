-- Reversa de 1251 (Reprogramados y Recibido en bodega). Borra lo anotado en esas columnas.
drop index if exists mon_despachos_reprogramados_idx;
drop index if exists mon_despachos_salida_de_idx;
alter table mon_despachos drop column if exists recibido_bodega_en;
alter table mon_despachos drop column if exists recibido_bodega_por;
alter table mon_despachos drop column if exists recibido_bodega_por_nombre;
alter table mon_despachos drop column if exists motivo_devolver;
alter table mon_despachos drop column if exists reprogramado_por_nombre;
alter table mon_despachos drop column if exists reprogramado_horario;
alter table mon_despachos drop column if exists reprogramado_courier;
alter table mon_despachos drop column if exists salida_de;
notify pgrst, 'reload schema';
select 'revertida 1251' as resultado;
