-- Reversa de 1276: quita el pago por adelantado desde la app (columnas, interruptor y permiso de respaldo).
alter table mon_despachos drop constraint if exists mon_despachos_adelanto_estado_check;
alter table mon_despachos drop constraint if exists mon_despachos_adelanto_forma_check;
drop index if exists mon_despachos_adelanto_espera_idx;
alter table mon_despachos
  drop column if exists adelanto_estado, drop column if exists adelanto_orden_id, drop column if exists adelanto_monto, drop column if exists adelanto_forma,
  drop column if exists adelanto_foto, drop column if exists adelanto_pedido_en, drop column if exists adelanto_pedido_por, drop column if exists adelanto_de_fin_semana,
  drop column if exists adelanto_observacion, drop column if exists adelanto_resuelto_por_nombre, drop column if exists adelanto_resuelto_en,
  drop column if exists adelanto_respaldo_en, drop column if exists adelanto_foto_banco;
alter table mon_config drop constraint if exists mon_config_adelanto_app_check;
alter table mon_config drop column if exists adelanto_app;
delete from permisos_persona where modulo = 'cobros-adelanto-delivery';
delete from permisos_rol where modulo = 'cobros-adelanto-delivery';
notify pgrst, 'reload schema';
select 'reversa 1276' as resultado, (select count(*) from information_schema.columns where table_name = 'mon_despachos' and column_name like 'adelanto\_%') as quedan_0;
