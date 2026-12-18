-- Reversa de la 1042: la decisión vuelve a llamarse «pedir_prueba».
alter table producto_mercado drop constraint if exists producto_mercado_decision_check;
update producto_mercado set decision = 'pedir_prueba' where decision = 'pedir';
alter table producto_mercado add constraint producto_mercado_decision_check check (decision in ('pedir_prueba', 'no_pedir'));
notify pgrst, 'reload schema';
