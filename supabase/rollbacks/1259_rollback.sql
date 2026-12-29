-- Reversa 1259 (1259_otro_precio_delivery.sql): quita lo del «el cliente dice otro precio». Se pierde el registro de los precios pedidos y aprobados.
drop index if exists mon_despachos_precio_pendiente_idx;
alter table mon_despachos drop constraint if exists mon_despachos_precio_estado_check;
alter table mon_despachos
  drop column if exists precio_estado, drop column if exists precio_orden_id, drop column if exists precio_original, drop column if exists precio_cliente,
  drop column if exists precio_foto, drop column if exists precio_pedido_en, drop column if exists precio_pedido_por, drop column if exists precio_aprobado,
  drop column if exists precio_motivo, drop column if exists precio_resuelto_por_nombre, drop column if exists precio_resuelto_en;
notify pgrst, 'reload schema';
