-- Pedidos Dropi (21 dic 2026): Dropi limita las consultas del detalle de cada orden a unas 90 por minuto, así que leer septiembre completo (9.438 órdenes) tomaba casi 2 horas.
-- La cantidad y el pago esperado solo importan en las órdenes ENTREGADAS (el costo y el pago son de las entregadas); las devoluciones y las que van en camino no hacen falta
-- (las que van en camino se leerán cuando se entreguen). `dropi_ordenes_sin_detalle` ahora devuelve solo ENTREGADAS sin leer, o entregadas leídas sin su pago esperado.
-- Solo cambia la función (misma firma, solo lee, solo la ejecuta el servidor). Se puede correr dos veces.

create or replace function dropi_ordenes_sin_detalle(p_pais uuid, p_desde date, p_hasta date, p_max integer)
returns table (referencia text)
language sql
stable
security invoker
set search_path = public
as $$
  select x.referencia_externa
  from ordenes x
  left join dropi_orden_montos mo on mo.pais_id = x.pais_id and mo.orden_referencia = x.referencia_externa
  where x.pais_id = p_pais
    and x.plataforma_id = (select id from plataformas where nombre = 'Dropi')
    and x.fecha >= p_desde and x.fecha <= p_hasta
    and upper(btrim(x.estado)) = 'ENTREGADO'
    and x.referencia_externa ~ '^[0-9]{1,12}$'
    and (mo.orden_referencia is null or mo.ganancia_proveedor is null)
  order by x.fecha, x.referencia_externa
  limit greatest(p_max, 0);
$$;
revoke execute on function dropi_ordenes_sin_detalle(uuid, date, date, integer) from public, anon, authenticated;
grant execute on function dropi_ordenes_sin_detalle(uuid, date, date, integer) to service_role;
notify pgrst, 'reload schema';

-- Revisión: cuántas órdenes ENTREGADAS de septiembre esperan su detalle (antes eran 9.438 entre entregadas y devueltas) y que la clave pública no puede llamar la función.
select
  (select count(*) from dropi_ordenes_sin_detalle((select id from paises where codigo = 'PA'), date '2026-09-01', date '2026-09-30', 100000)) as sep_2026_entregadas_por_leer,
  (select count(*) from ordenes o where o.pais_id = (select id from paises where codigo = 'PA') and upper(btrim(o.estado)) = 'ENTREGADO' and o.fecha between date '2026-09-01' and date '2026-09-30') as sep_2026_entregadas_en_total,
  has_function_privilege('anon', 'dropi_ordenes_sin_detalle(uuid, date, date, integer)', 'execute') as anon_llama_sin_detalle;
