-- Reversa de la 1248: quita los pedidos extra de las guías (cada guía vuelve a tener solo su pedido principal).
drop index if exists tienda_guias_otras_ordenes;
alter table tienda_guias drop column if exists otras_ordenes;
notify pgrst, 'reload schema';
