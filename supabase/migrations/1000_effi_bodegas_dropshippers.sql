-- Las bodegas de los dropshippers en Effi (4 dic 2026, pedido de Hernán): en Effi, privatizar un producto es dejarle unidades en una bodega con el nombre de la
-- tienda del dropshipper. La lectura de artículos guarda esas bodegas con su stock (y desde cuándo el sistema las ve) y la de ventas, lo que vendió cada una en
-- 30 días: la ficha las muestra y el tablero arma «Verificar con dropshipper». Solo se leen; el sistema no las toca. Código: src/lib/effi/dropshippers.ts.
-- Se puede correr más de una vez. Reversa: supabase/rollbacks/1000_rollback.sql

alter table effi_publicaciones add column if not exists bodegas_dropshippers jsonb;
alter table effi_publicaciones add column if not exists ventas_dropshippers jsonb;
alter table effi_publicaciones add column if not exists ventas_dropshippers_en timestamptz;

select case when (select count(*) from information_schema.columns where table_name = 'effi_publicaciones' and column_name in ('bodegas_dropshippers', 'ventas_dropshippers', 'ventas_dropshippers_en')) = 3
  then 'quedó: effi_publicaciones tiene las bodegas y las ventas de los dropshippers' else 'NO quedó: faltan columnas en effi_publicaciones' end as resultado;
