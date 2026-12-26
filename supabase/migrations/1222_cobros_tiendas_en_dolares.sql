-- Cuentas por cobrar: el efectivo contra entrega de las tiendas de Costa Rica entra en dólares, no en colones.
--
-- `fin_cartera` es solo en dólares, pero `fin_sincronizar_tiendas()` (0962) copiaba el saldo tal como viene de la orden: desde el
-- 22 dic 2026 los colones de Nuvo Costa Rica quedaron como si fueran dólares (8,28 millones) e inflaron la Proyección de caja.
-- Ahora lo de una tienda cuya entidad usa otra moneda se divide entre su tasa (`fin_tasa_hoy`). Sin ninguna tasa no entra: es
-- mejor que falte a que salga mal. Lo de Panamá no cambia. No toca órdenes, remesas, `fin_tiendas_mensual` ni lo editado a mano.
-- Se puede correr dos veces. Reversa: `supabase/rollbacks/1222_rollback.sql`.

-- Unidades de una moneda por 1 USD hoy: el cierre del mes de Tipos de cambio (0923) o, si no hay, la última cotización diaria.
create or replace function fin_tasa_hoy(p_moneda text) returns numeric
language sql stable set search_path = public as $$
  select case when p_moneda is null or p_moneda = 'USD' then 1::numeric
    else coalesce(
      fin_tasa(p_moneda, fin_cartera_hoy(), 'cierre'),
      (select d.por_usd::numeric from tipos_cambio d where d.moneda = p_moneda and d.por_usd > 0 order by d.fecha desc limit 1)
    ) end
$$;
revoke all on function fin_tasa_hoy(text) from public, anon, authenticated;
grant execute on function fin_tasa_hoy(text) to service_role;

create or replace function fin_sincronizar_tiendas()
returns table (meses integer, documentos integer)
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_meses integer := 0;
  v_docs integer := 0;
begin
  with o as (
    select o.periodo, o.unidad_id,
           count(*) as ordenes,
           count(*) filter (where o.estado_entrega = 'entregada') as entregadas,
           count(*) filter (where o.estado_entrega = 'cancelada') as canceladas,
           count(*) filter (where o.estado_entrega = 'devuelta') as devueltas,
           coalesce(sum(o.total) filter (where o.estado_entrega = 'entregada'), 0) as ventas,
           coalesce(sum(o.cod_esperado) filter (where o.estado_entrega not in ('cancelada', 'devuelta')), 0) as esperado
    from ven_ordenes o group by 1, 2
  ), c as (
    select date_trunc('month', s.fecha)::date as periodo, s.unidad_id,
           coalesce(sum(s.cobrado), 0) as cobrado, coalesce(sum(s.remitido), 0) as remitido
    from ven_cod_saldo s group by 1, 2
  ), ins as (
    insert into fin_tiendas_mensual (periodo, unidad_id, ordenes, entregadas, canceladas, devueltas, ventas_entregadas,
                                     cod_esperado, cod_cobrado, cod_remitido, origen_clave, actualizado_en)
    select o.periodo, o.unidad_id, o.ordenes, o.entregadas, o.canceladas, o.devueltas, o.ventas, o.esperado,
           coalesce(c.cobrado, 0), coalesce(c.remitido, 0),
           'tiendas|' || o.unidad_id::text || '|' || to_char(o.periodo, 'YYYY-MM'), now()
    from o left join c on c.periodo = o.periodo and c.unidad_id = o.unidad_id
    where o.periodo is not null
    on conflict (origen_clave) do update set
      ordenes = excluded.ordenes, entregadas = excluded.entregadas, canceladas = excluded.canceladas,
      devueltas = excluded.devueltas, ventas_entregadas = excluded.ventas_entregadas, cod_esperado = excluded.cod_esperado,
      cod_cobrado = excluded.cod_cobrado, cod_remitido = excluded.cod_remitido, actualizado_en = now()
    returning 1
  )
  select count(*) into v_meses from ins;

  -- Efectivo por cobrar a mensajeros y transportadoras, en dólares: lo de una tienda de otra moneda se divide entre su tasa.
  with tasas as (
    select u.id as unidad_id, fin_tasa_hoy(e.moneda) as tasa
    from fin_unidades u left join fin_entidades e on e.id = u.entidad_id
  ), saldo as (
    select s.unidad_id,
           coalesce(r.nombre, nullif(trim(s.transportista), ''), 'Sin asignar') as quien,
           greatest(round(sum(s.pendiente) / t.tasa, 2), 0.01) as pendiente, min(s.fecha) as desde
    from ven_cod_saldo s join tasas t on t.unidad_id = s.unidad_id left join del_repartidores r on r.id = s.repartidor_id
    where s.pendiente > 0 and t.tasa > 0 group by 1, 2, t.tasa
  ), up as (
    insert into fin_cartera (clase, contraparte, unidad_id, documento, fecha, motivo, monto, origen, origen_clave)
    select 'cobrar', s.quien, s.unidad_id, 'Efectivo contra entrega', s.desde,
           'Cobrado al cliente y todavía sin remesar', s.pendiente, 'tiendas', 'cod|' || s.unidad_id::text || '|' || upper(s.quien)
    from saldo s
    on conflict (origen_clave) do update set monto = excluded.monto, fecha = excluded.fecha, actualizado_en = now()
      where fin_cartera.editado_a_mano = false
    returning 1
  )
  select count(*) into v_docs from up;

  delete from fin_cartera c
  where c.origen = 'tiendas' and c.editado_a_mano = false
    and not exists (select 1 from fin_cartera_abonos a where a.documento_id = c.id)
    and not exists (
      select 1 from ven_cod_saldo s
      join fin_unidades u on u.id = s.unidad_id
      left join fin_entidades e on e.id = u.entidad_id
      left join del_repartidores r on r.id = s.repartidor_id
      where s.pendiente > 0 and fin_tasa_hoy(e.moneda) > 0
        and c.origen_clave = 'cod|' || s.unidad_id::text || '|' || upper(coalesce(r.nombre, nullif(trim(s.transportista), ''), 'Sin asignar'))
    );
  return query select v_meses, v_docs;
end;
$$;
revoke all on function fin_sincronizar_tiendas() from public, anon, authenticated;
grant execute on function fin_sincronizar_tiendas() to service_role;

-- Corrige ya lo que está cargado, sin esperar a la madrugada.
select * from fin_sincronizar_tiendas();

notify pgrst, 'reload schema';

-- Revisión: «quedo» debe decir true.
select
  coalesce(sum(c.monto), 0) < 100000 and (select prosrc like '%fin_tasa_hoy%' from pg_proc where proname = 'fin_sincronizar_tiendas' and pronamespace = 'public'::regnamespace) as quedo,
  count(c.id) as documentos_cr,
  coalesce(sum(c.monto), 0) as total_cr_en_dolares,
  round(fin_tasa_hoy('CRC'), 2) as colones_por_dolar
from fin_unidades u
join fin_entidades e on e.id = u.entidad_id and e.moneda = 'CRC'
left join fin_cartera c on c.unidad_id = u.id and c.origen = 'tiendas';
