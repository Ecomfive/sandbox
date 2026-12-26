-- Ventas por tienda: lo de Costa Rica entra en dólares en los totales de finanzas.
--
-- `ven_ordenes` guarda el monto como lo cobra la tienda: en Nuvo Costa Rica son colones, aunque su `moneda` diga USD. Las órdenes se
-- quedan así (mensajeros, guías y remesas usan ese monto). Lo que cambia son los totales, que sumaban colones como si fueran dólares:
-- ahora leen `ven_ordenes_usd`, la misma orden dividida entre la cotización del día del pedido (así un mes pasado no se mueve solo).
-- Los costos de mercancía ya estaban en dólares y no se tocan. Lo de Panamá no cambia. No escribe en `ven_ordenes`.
--
-- Pide la 1222. Se puede correr dos veces. Cambia la versión que esté puesta de cada función (sirve antes o después de la 1207).
-- Reversa: `supabase/rollbacks/1223_rollback.sql`.

-- Unidades de una moneda por 1 USD un día: la última cotización hasta ese día o, si es anterior a todas, la primera que haya.
create or replace function fin_tasa_dia(p_moneda text, p_fecha date) returns numeric
language sql stable set search_path = public as $$
  select case when p_moneda is null or p_moneda = 'USD' then 1::numeric
    else coalesce(
      (select d.por_usd from tipos_cambio d where d.moneda = p_moneda and d.fecha <= p_fecha order by d.fecha desc limit 1),
      (select d.por_usd from tipos_cambio d where d.moneda = p_moneda order by d.fecha limit 1)
    ) end
$$;
revoke all on function fin_tasa_dia(text, date) from public, anon, authenticated;
grant execute on function fin_tasa_dia(text, date) to service_role;

-- La orden con sus montos en dólares. Sin ninguna cotización de su moneda, los montos quedan vacíos (no suman).
create or replace view ven_ordenes_usd with (security_invoker = true) as
select
  o.id, o.unidad_id, o.numero, o.fecha, o.periodo, o.fase, o.estado_pago, o.estado_entrega, o.metodo_pago, o.transportista,
  o.repartidor_id, o.fecha_envio, o.creado_origen,
  t.moneda as moneda_tienda, t.tasa,
  (o.subtotal / t.tasa)::numeric(14, 2) as subtotal,
  (o.envio / t.tasa)::numeric(14, 2) as envio,
  (o.descuento / t.tasa)::numeric(14, 2) as descuento,
  (o.total / t.tasa)::numeric(14, 2) as total,
  (o.costo_envio / t.tasa)::numeric(14, 2) as costo_envio,
  (o.cod_esperado / t.tasa)::numeric(12, 2) as cod_esperado,
  (o.cod_cobrado / t.tasa)::numeric(12, 2) as cod_cobrado
from ven_ordenes o
left join fin_unidades u on u.id = o.unidad_id
left join fin_entidades e on e.id = u.entidad_id
left join (select moneda, fecha, max(por_usd) as por_usd from tipos_cambio group by moneda, fecha) c on c.moneda = e.moneda and c.fecha = o.fecha
cross join lateral (
  select coalesce(e.moneda, 'USD') as moneda,
    case when coalesce(e.moneda, 'USD') = 'USD' then 1::numeric else coalesce(c.por_usd, fin_tasa_dia(e.moneda, o.fecha)) end as tasa
) t;
comment on view ven_ordenes_usd is 'Portal AF4 360°: cada orden de tienda con sus montos en dólares (los de Costa Rica, a la cotización del día del pedido). Para totales; el monto que cobra la tienda está en ven_ordenes.';
revoke all on ven_ordenes_usd from anon, authenticated;
grant select on ven_ordenes_usd to service_role;

-- Los totales pasan a leer la orden en dólares.
do $cambio$
declare n text; f record; v_antes text; v_despues text;
begin
  foreach n in array array['ven_ventas_diarias', 'ven_ventas_semana', 'fin_proyeccion_ventas', 'fin_comite_tiendas_mes', 'fin_plan_historia', 'fin_plan_dias_semana',
    'fin_tesoreria_costo_cobro', 'fin_ue_lineas', 'fin_ingresos_desde_ordenes', 'fin_inventario_precio_referencia', 'fin_sincronizar_tiendas'] loop
    if not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = n) then raise exception 'Falta la función %.', n; end if;
    for f in select oid from pg_proc where pronamespace = 'public'::regnamespace and proname = n loop
      v_antes := pg_get_functiondef(f.oid);
      continue when v_antes ~ '\mven_ordenes_usd\M';
      v_despues := regexp_replace(v_antes, '\mven_ordenes\M', 'ven_ordenes_usd', 'g');
      if v_despues = v_antes then raise exception 'La función % no lee ven_ordenes: revisar antes de seguir.', n; end if;
      v_antes := v_despues;
      if n = 'fin_inventario_precio_referencia' then
        -- El precio de la línea también viene en la moneda de la tienda.
        v_despues := replace(v_antes, 'l.precio * l.cantidad as valor', 'l.precio / o.tasa * l.cantidad as valor');
        if v_despues = v_antes then raise exception 'No se encontró el precio de la línea en %.', n; end if;
      elsif n = 'fin_sincronizar_tiendas' then
        v_despues := replace(replace(replace(v_antes, 'sum(s.cobrado)', 'sum(round(s.cobrado / t.tasa, 2))'), 'sum(s.remitido)', 'sum(round(s.remitido / t.tasa, 2))'),
          'from ven_cod_saldo s group by 1, 2', 'from ven_cod_saldo s join ven_ordenes_usd t on t.id = s.orden_id group by 1, 2');
        if v_despues not like '%sum(round(s.cobrado / t.tasa, 2))%' or v_despues not like '%join ven_ordenes_usd t on t.id = s.orden_id%' then
          raise exception 'No se encontró el efectivo cobrado en %.', n;
        end if;
      end if;
      execute v_despues;
    end loop;
  end loop;

  foreach n in array array['ven_resumen_mensual', 'cli_ordenes_margen'] loop
    v_antes := pg_get_viewdef(('public.' || n)::regclass);
    continue when v_antes ~ '\mven_ordenes_usd\M';
    v_despues := regexp_replace(v_antes, '\mven_ordenes\M', 'ven_ordenes_usd', 'g');
    if v_despues = v_antes then raise exception 'La vista % no lee ven_ordenes: revisar antes de seguir.', n; end if;
    execute format('create or replace view public.%I with (security_invoker = true) as %s', n, v_despues);
  end loop;
end $cambio$;

-- Corrige ya los meses guardados, sin esperar a la madrugada.
select * from fin_sincronizar_tiendas();

notify pgrst, 'reload schema';

-- Revisión: «quedo» debe decir true.
select
  (select count(*) = 11 from pg_proc where pronamespace = 'public'::regnamespace and prosrc like '%ven_ordenes_usd%')
    and (select count(*) = 2 from (values ('ven_resumen_mensual'), ('cli_ordenes_margen')) v(n) where pg_get_viewdef(('public.' || v.n)::regclass) like '%ven_ordenes_usd%')
    and not exists (select 1 from ven_ordenes_usd where total is null)
    and not exists (select 1 from ven_ordenes_usd d join ven_ordenes o on o.id = d.id where d.moneda_tienda = 'USD' and d.total <> o.total) as quedo,
  (select count(*) from ven_ordenes_usd where moneda_tienda = 'CRC') as ordenes_cr,
  (select coalesce(sum(o.total), 0) from ven_ordenes o join ven_ordenes_usd d on d.id = o.id where d.moneda_tienda = 'CRC') as total_cr_en_colones,
  (select coalesce(sum(total), 0) from ven_ordenes_usd where moneda_tienda = 'CRC') as total_cr_en_dolares;
