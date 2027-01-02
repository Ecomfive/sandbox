-- Reversa de la 1279: como estaban en la 0991, la 1008 y la 0921. No hay datos que devolver.
alter function fin_dropi_es_ganancia(text, text) set search_path = public;
alter function fin_sincronizar_dropi() reset statement_timeout;
drop view if exists del_transportistas_vistos;
create view del_transportistas_vistos
with (security_invoker = true) as
select
  o.transportista,
  count(*)::integer as ordenes,
  count(*) filter (where o.metodo_pago = 'efectivo')::integer as ordenes_efectivo,
  coalesce(sum(o.total) filter (where o.metodo_pago = 'efectivo'), 0)::numeric(14, 2) as efectivo,
  max(coalesce(o.fecha_envio, o.fecha)) as ultima,
  t.repartidor_id,
  coalesce(t.a_mano, false) as a_mano
from ven_ordenes o
left join del_transportistas t on t.transportista = o.transportista
where o.estado_entrega = 'entregada' and o.transportista is not null and length(btrim(o.transportista)) > 0
group by o.transportista, t.repartidor_id, t.a_mano;
revoke all on del_transportistas_vistos from anon, authenticated;
notify pgrst, 'reload schema';
select case when (select proconfig is not null from pg_proc where oid = 'public.fin_dropi_es_ganancia(text, text)'::regprocedure) then 'sí, se devolvió' else 'NO' end as quedo;
