-- 1213 · Historial del precio de venta a las tiendas (Kenku y ClickSi). Pedido de María José (24 dic 2026): cada precio vale desde una
-- fecha, el anterior no se borra y cada pedido toma el vigente a su fecha. `precio` vacío = desde ese día no tiene precio.
-- Se puede correr dos veces sin problema.

alter table fin_precios_tienda add column if not exists vigente_desde date not null default ((now() at time zone 'America/Panama')::date);
alter table fin_precios_tienda alter column precio drop not null;
alter table fin_precios_tienda drop constraint if exists fin_precios_tienda_pkey;
alter table fin_precios_tienda add constraint fin_precios_tienda_pkey primary key (sku_maestro_id, tienda, vigente_desde);

-- Revisión: debe decir «ok».
select case
  when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'fin_precios_tienda' and column_name = 'vigente_desde')
   and (select count(*) from information_schema.key_column_usage where table_schema = 'public' and constraint_name = 'fin_precios_tienda_pkey') = 3
  then 'ok' else 'FALTA' end as estado;
