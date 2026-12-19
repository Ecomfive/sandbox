-- Filtro de productos › «Pasar a Compras» (19 dic 2026, pedido de Hernán): la fila de Filtro guarda la compra que se creó
-- desde ella, para que la ficha muestre «Ya pasó a Compras: ECOM01-…» y no se compre dos veces sin verlo.

alter table wms_filtro_productos add column if not exists compra_id uuid references wms_compras(id) on delete set null;
create index if not exists wms_filtro_productos_compra_idx on wms_filtro_productos (compra_id);

notify pgrst, 'reload schema';

-- Cómo quedó.
select case
  when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'wms_filtro_productos' and column_name = 'compra_id')
  then 'QUEDÓ: Filtro de productos guarda la compra'
  else 'REVISAR: falta la columna compra_id'
end as resultado;
