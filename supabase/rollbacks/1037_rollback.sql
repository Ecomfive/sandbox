-- Reversa de la 1037: quita «Dónde se vende» (anunciantes, decisiones, pedidos y palabras clave). La competencia leída no se toca.
drop table if exists producto_mercado;
alter table skus_maestros drop column if exists palabras_clave;
notify pgrst, 'reload schema';
