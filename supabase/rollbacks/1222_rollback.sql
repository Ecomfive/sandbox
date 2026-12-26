-- Reversa de 1222: vuelve la función de la 0962 (copia el saldo sin convertir: los colones de Costa Rica vuelven a contar como dólares).
-- Si la 1207 (espacios) ya se corrió, después de esta hay que volver a poner `workspace_id` en sus «on conflict» como hace la 1207.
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

  -- Efectivo por cobrar a mensajeros y transportadoras.
  with saldo as (
    select s.unidad_id,
           coalesce(r.nombre, nullif(trim(s.transportista), ''), 'Sin asignar') as quien,
           sum(s.pendiente) as pendiente, min(s.fecha) as desde
    from ven_cod_saldo s left join del_repartidores r on r.id = s.repartidor_id
    where s.pendiente > 0 group by 1, 2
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
      select 1 from ven_cod_saldo s left join del_repartidores r on r.id = s.repartidor_id
      where s.pendiente > 0
        and c.origen_clave = 'cod|' || s.unidad_id::text || '|' || upper(coalesce(r.nombre, nullif(trim(s.transportista), ''), 'Sin asignar'))
    );
  return query select v_meses, v_docs;
end;
$$;
revoke all on function fin_sincronizar_tiendas() from public, anon, authenticated;
drop function if exists fin_tasa_hoy(text);
