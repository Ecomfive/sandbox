-- Reversa de 1252 (entregas en parte). Borra lo anotado en esas columnas.
drop index if exists mon_despachos_iba_con_idx;
alter table mon_despachos drop constraint if exists mon_despachos_entrega_parcial_check;
alter table mon_despachos drop column if exists entrega_parcial;
alter table mon_despachos drop column if exists iba_con;
notify pgrst, 'reload schema';
select 'revertida 1252' as resultado;
