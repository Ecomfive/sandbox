-- Reversa de 1047_rastreo_transportadoras_cr.sql
drop function if exists ven_tomar_rastreo(uuid[], uuid, integer);
drop table if exists ven_rastreos;
select case when to_regclass('public.ven_rastreos') is null then 'sí' else 'no' end as reversa_lista;
