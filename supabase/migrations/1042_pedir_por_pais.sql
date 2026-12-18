-- «Pedir» por país (18 dic 2026, pedido de Hernán): en «Dónde se vende» cada país queda solo en «Pedir» o «No pedir» (o sin decidir).
-- La decisión de pedir es el aviso para Compras: Producto cuenta los «Por pedir» y filtra por país, y Compras avisa al crear la
-- compra de ese producto. Antes la decisión se llamaba «pedir_prueba»; pasa a «pedir».

alter table producto_mercado drop constraint if exists producto_mercado_decision_check;
update producto_mercado set decision = 'pedir' where decision = 'pedir_prueba';
alter table producto_mercado add constraint producto_mercado_decision_check check (decision in ('pedir', 'no_pedir'));

notify pgrst, 'reload schema';

-- Cómo quedó.
select case
  when not exists (select 1 from producto_mercado where decision = 'pedir_prueba')
   and exists (select 1 from pg_constraint where conname = 'producto_mercado_decision_check' and conrelid = 'producto_mercado'::regclass and pg_get_constraintdef(oid) like '%''pedir''::text%')
  then 'QUEDÓ: la decisión es «pedir» o «no pedir»'
  else 'REVISAR: falta algo'
end as resultado;
