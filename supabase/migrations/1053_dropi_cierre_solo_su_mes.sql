-- Pedidos Dropi › Cierre de mes: corrección de la regla de la 1052 (19 dic 2026). La 1052 marcaba, al cerrar un mes, TODAS las órdenes terminadas
-- con fecha hasta su último día; al cerrar septiembre por primera vez habría marcado también marzo a agosto (el historial entero). La regla correcta:
-- al cerrar el mes M entran las órdenes terminadas de M y las de MESES YA CERRADOS que estaban en camino cuando se cerraron y ahora terminaron;
-- los meses anteriores que todavía no se han cerrado esperan su propio cierre.
-- `dropi_fecha_entra_al_cierre(país, mes, fecha)` dice si una orden con esa fecha entra al cierre de ese mes; la usan `dropi_cierre_previo` y
-- `dropi_cerrar_mes` (se reemplazan aquí; nada se había cerrado todavía). Se puede correr dos veces. Reversa: supabase/rollbacks/1053_rollback.sql.

create or replace function dropi_fecha_entra_al_cierre(p_pais uuid, p_mes date, p_fecha date)
returns boolean
language sql
stable
security invoker
set search_path = public
as $$
  select p_fecha <= (p_mes + interval '1 month' - interval '1 day')::date
    and (
      p_fecha >= p_mes
      or exists (select 1 from dropi_cierres c where c.pais_id = p_pais and c.mes = date_trunc('month', p_fecha)::date)
    );
$$;

create or replace function dropi_cierre_previo(p_pais uuid, p_mes date)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with dropi as (select id from plataformas where nombre = 'Dropi'),
  fin as (select (p_mes + interval '1 month' - interval '1 day')::date as dia),
  o as (
    select upper(btrim(x.estado)) as estado, x.cierre_mes, x.fecha, x.referencia_externa as ref,
           dropi_fecha_entra_al_cierre(p_pais, p_mes, x.fecha) as entra
    from ordenes x
    where x.pais_id = p_pais and x.plataforma_id = (select id from dropi) and x.fecha <= (select dia from fin) and x.cierre_mes is null
  ),
  sin as (
    select o.ref, o.entra, s.cierre_mes as cierre_anotado
    from o left join dropi_orden_seguimiento s on s.pais_id = p_pais and s.orden_referencia = o.ref
    where o.estado in ('SINIESTRO', 'INCAUTADO')
  )
  select jsonb_build_object(
    'entregadas', (select count(*) from o where entra and estado = 'ENTREGADO'),
    'devueltas', (select count(*) from o where entra and estado in ('DEVOLUCION', 'DEVOLUCION EN BODEGA')),
    'siniestros_del_mes', (select count(*) from sin where cierre_anotado = p_mes),
    'siniestros_otro_mes', (select count(*) from sin where cierre_anotado is not null and cierre_anotado <> p_mes),
    'siniestros_sin_decidir', (select count(*) from sin where cierre_anotado is null and entra),
    'en_camino', (select count(*) from o where entra and estado not in ('ENTREGADO', 'DEVOLUCION', 'DEVOLUCION EN BODEGA', 'SINIESTRO', 'INCAUTADO', 'CANCELADO', 'RECHAZADO', 'CANCELADO POR TRANSPORTADORA')),
    'viejas_sin_terminar', (select count(*) from o where entra and fecha < (now() at time zone 'America/Panama')::date - 30 and estado not in ('ENTREGADO', 'DEVOLUCION', 'DEVOLUCION EN BODEGA', 'SINIESTRO', 'INCAUTADO', 'CANCELADO', 'RECHAZADO', 'CANCELADO POR TRANSPORTADORA')),
    'ya_marcadas', (select count(*) from ordenes z where z.pais_id = p_pais and z.plataforma_id = (select id from dropi) and z.cierre_mes = p_mes)
  );
$$;

create or replace function dropi_cerrar_mes(p_pais uuid, p_mes date, p_por uuid, p_coste numeric, p_resumen jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_dropi uuid;
  v_fin date;
  v_entregadas integer := 0;
  v_devueltas integer := 0;
  v_siniestros integer := 0;
begin
  select id into v_dropi from plataformas where nombre = 'Dropi';
  if v_dropi is null then raise exception 'No existe la plataforma Dropi'; end if;
  if p_mes <> date_trunc('month', p_mes)::date then raise exception 'El mes debe ser el día 1'; end if;
  if p_mes >= date_trunc('month', (now() at time zone 'America/Panama'))::date then raise exception 'Ese mes todavía no terminó'; end if;
  if exists (select 1 from dropi_cierres where pais_id = p_pais and mes = p_mes) then raise exception 'Ese mes ya está cerrado'; end if;
  v_fin := (p_mes + interval '1 month' - interval '1 day')::date;

  with marcadas as (
    update ordenes set cierre_mes = p_mes
    where pais_id = p_pais and plataforma_id = v_dropi and cierre_mes is null
      and upper(btrim(estado)) in ('ENTREGADO', 'DEVOLUCION', 'DEVOLUCION EN BODEGA')
      and dropi_fecha_entra_al_cierre(p_pais, p_mes, fecha)
    returning upper(btrim(estado)) as estado
  )
  select count(*) filter (where estado = 'ENTREGADO'), count(*) filter (where estado <> 'ENTREGADO') into v_entregadas, v_devueltas from marcadas;

  -- Un siniestro anotado para este mes entra aunque sea de un mes anterior (lo decidió Hernán).
  with marcadas as (
    update ordenes o set cierre_mes = p_mes
    from dropi_orden_seguimiento s
    where o.pais_id = p_pais and o.plataforma_id = v_dropi and o.cierre_mes is null and o.fecha <= v_fin
      and upper(btrim(o.estado)) in ('SINIESTRO', 'INCAUTADO')
      and s.pais_id = o.pais_id and s.orden_referencia = o.referencia_externa and s.cierre_mes = p_mes
    returning o.id
  )
  select count(*) into v_siniestros from marcadas;

  insert into dropi_cierres (pais_id, mes, cerrado_por, ordenes_marcadas, entregadas, devueltas, siniestros, coste_productos, resumen)
  values (p_pais, p_mes, p_por, v_entregadas + v_devueltas + v_siniestros, v_entregadas, v_devueltas, v_siniestros, p_coste, coalesce(p_resumen, '{}'::jsonb));

  return jsonb_build_object('entregadas', v_entregadas, 'devueltas', v_devueltas, 'siniestros', v_siniestros);
end;
$$;

revoke execute on function dropi_fecha_entra_al_cierre(uuid, date, date) from public, anon, authenticated;
revoke execute on function dropi_cierre_previo(uuid, date) from public, anon, authenticated;
revoke execute on function dropi_cerrar_mes(uuid, date, uuid, numeric, jsonb) from public, anon, authenticated;
grant execute on function dropi_fecha_entra_al_cierre(uuid, date, date) to service_role;
grant execute on function dropi_cierre_previo(uuid, date) to service_role;
grant execute on function dropi_cerrar_mes(uuid, date, uuid, numeric, jsonb) to service_role;
notify pgrst, 'reload schema';

-- Revisión: lo que entraría hoy al cierre de septiembre de 2026 en Panamá (no cierra nada): ahora solo las órdenes de septiembre.
select
  (select dropi_cierre_previo(p.id, date '2026-09-01') from paises p where p.codigo = 'PA') as previo_sep_2026_panama,
  has_function_privilege('anon', 'dropi_fecha_entra_al_cierre(uuid, date, date)', 'execute') as anon_puede,
  (select count(*) from ordenes where cierre_mes is not null) as ordenes_ya_marcadas;
