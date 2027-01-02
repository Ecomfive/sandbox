-- 1279 · La actualización diaria de Dropi en Finanzas ya no se corta por tiempo (1 ene 2027, pedido de Hernán).
-- Desde el 30 dic 2026 `fin_sincronizar_dropi` pasaba de los 8 segundos que da la base y fallaba cada madrugada; con ella se quedaban
-- sin actualizar las ventas de las tiendas, que van después en la misma tarea.
-- (1) Reconocer la ganancia en la billetera: la misma regla de la 0991, pero sin `search_path` propio. Con él, Postgres llamaba a la
--     función línea por línea; sin él la integra en la consulta. Solo usa funciones internas de Postgres, así que no lo necesita.
-- (2) La función tiene su propio límite de 30 segundos, para que no vuelva a cortarse cuando crezca la billetera.
-- (3) El efectivo de cada transportista se suma en dólares: lo de Costa Rica y Venezuela salía en su moneda con el signo US$.
-- No cambia datos ni permisos. Reversa: supabase/rollbacks/1279_rollback.sql. Se puede correr dos veces.

alter function fin_dropi_es_ganancia(text, text) reset search_path;
alter function fin_sincronizar_dropi() set statement_timeout = '30s';

create or replace view del_transportistas_vistos
with (security_invoker = true) as
select
  o.transportista,
  count(*)::integer as ordenes,
  count(*) filter (where o.metodo_pago = 'efectivo')::integer as ordenes_efectivo,
  coalesce(sum(d.total) filter (where o.metodo_pago = 'efectivo'), 0)::numeric(14, 2) as efectivo,
  max(coalesce(o.fecha_envio, o.fecha)) as ultima,
  t.repartidor_id,
  coalesce(t.a_mano, false) as a_mano,
  -- En qué moneda se cobraron esas órdenes (el efectivo ya va en dólares).
  string_agg(distinct d.moneda_tienda, ', ') as monedas
from ven_ordenes o
join ven_ordenes_usd d on d.id = o.id
left join del_transportistas t on t.transportista = o.transportista
where o.estado_entrega = 'entregada' and o.transportista is not null and length(btrim(o.transportista)) > 0
group by o.transportista, t.repartidor_id, t.a_mano;

notify pgrst, 'reload schema';

-- Se corre una vez, para que lo de estos días quede al día sin esperar a la madrugada.
set statement_timeout = '60s';
select * from fin_sincronizar_dropi();

select
  case when (select proconfig is null from pg_proc where oid = 'public.fin_dropi_es_ganancia(text, text)'::regprocedure)
    and (select 'statement_timeout=30s' = any (proconfig) from pg_proc where oid = 'public.fin_sincronizar_dropi()'::regprocedure)
    and (select max(actualizado_en) >= now() - interval '5 minutes' from fin_dropi_mensual)
  then 'sí' else 'NO' end as quedo,
  (select count(*) from fin_dropi_mensual where actualizado_en >= now() - interval '5 minutes') as meses_al_dia,
  (select count(*) from del_transportistas_vistos where monedas <> 'USD') as transportistas_en_otra_moneda;
