-- Envíos Delivery › Varios pedidos del mismo cliente (29 dic 2026, pedido de María José, punto 5 y fichas A/A2):
-- en un envío con varios pedidos, el delivery marca cuál entregó. Lo entregado queda ENTREGADO con `entrega_parcial = 'por_revisar'` («Entregado, por
-- revisar») hasta que Despacho lo revisa ('revisada'); cada pedido que no se quedó pasa a su propia fila «Por devolver a bodega» con su motivo y
-- `iba_con` (la fila del envío con el que iba). El envío se le paga una vez y lo pagan solo los pedidos entregados.
-- Sin tablas nuevas: solo columnas en `mon_despachos` (ya protegida por espacio). La lectura de Monday no toca estas columnas.
-- Se puede correr más de una vez.
-- Reversa: supabase/rollbacks/1252_rollback.sql

alter table mon_despachos add column if not exists entrega_parcial text;
alter table mon_despachos add column if not exists iba_con text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'mon_despachos_entrega_parcial_check') then
    alter table mon_despachos add constraint mon_despachos_entrega_parcial_check check (entrega_parcial is null or entrega_parcial in ('por_revisar', 'revisada'));
  end if;
end $$;

create index if not exists mon_despachos_iba_con_idx on mon_despachos (iba_con) where iba_con is not null;

notify pgrst, 'reload schema';

select 'quedó: entregas en parte' as resultado,
  (select count(*) from information_schema.columns where table_name = 'mon_despachos' and column_name in ('entrega_parcial', 'iba_con')) as columnas_nuevas_2,
  (select count(*) from pg_constraint where conname = 'mon_despachos_entrega_parcial_check') as regla_1,
  (select count(*) from pg_indexes where indexname = 'mon_despachos_iba_con_idx') as indice_1;
