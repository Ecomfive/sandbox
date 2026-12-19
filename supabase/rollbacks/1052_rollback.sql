-- Reversa de 1052_cambios_direccion_drop.sql
drop table if exists ven_cambios_drop;
select case when to_regclass('public.ven_cambios_drop') is null then 'sí' else 'no' end as reversa_lista;
