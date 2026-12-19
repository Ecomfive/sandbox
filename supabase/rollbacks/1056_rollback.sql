-- Reversa de 1056_llamadas.sql
drop table if exists ven_llamadas;
select case when to_regclass('public.ven_llamadas') is null then 'sí' else 'no' end as reversa_lista;
