-- Pedidos Dropi › Cierre de mes (19 dic 2026, pedido de Hernán): cerrar septiembre 2026 (y los meses que siguen) en el sistema.
-- «Cerrar mes» marca cada orden terminada (entregada, devuelta, devuelta en bodega) con el mes del cierre —CIERRE SEP-2026— y esa marca
-- NO se cambia nunca. Las que siguen en camino quedan sin marca («Pendiente») y entran al cierre del mes en que terminen: cerrar el mes M
-- marca todas las órdenes terminadas con fecha hasta el último día de M que aún no tengan marca. Los siniestros se deciden uno por uno
-- (`dropi_orden_seguimiento.cierre_mes`, 1051): al cerrar M entran solo los que se anotaron para M.
-- 1. `ordenes.cierre_mes` (día 1 del mes) y un disparador que impide cambiarla una vez puesta.
-- 2. `dropi_cierres`: un renglón por mes cerrado, con la foto de las cifras al cerrar (el resumen del mes y el coste de productos),
--    para que un pago que llegue después no cambie ese cierre.
-- 3. `dropi_cierre_previo(país, mes)`: lo que entraría al cierre y lo que se queda fuera (para revisar antes de cerrar).
-- 4. `dropi_cerrar_mes(país, mes, quién, coste, resumen)`: marca las órdenes y guarda el cierre, todo o nada. Un mes que no terminó o ya
--    está cerrado no se cierra.
-- 5. `dropi_cierre_tardios(país, mes)`: los movimientos de billetera de las órdenes de un cierre que llegaron DESPUÉS de cerrarlo.
-- Solo el servidor (clave de servicio) toca estos datos. Se puede correr dos veces. Reversa: supabase/rollbacks/1052_rollback.sql.

alter table ordenes add column if not exists cierre_mes date
  check (cierre_mes is null or cierre_mes = date_trunc('month', cierre_mes)::date);
comment on column ordenes.cierre_mes is 'El mes (día 1) del cierre en el que se contó esta orden de Dropi. Una vez puesto no cambia (1052).';
create index if not exists ordenes_cierre_idx on ordenes (pais_id, cierre_mes) where cierre_mes is not null;

create or replace function ordenes_cierre_inmutable() returns trigger
language plpgsql
as $$
begin
  if old.cierre_mes is not null and new.cierre_mes is distinct from old.cierre_mes then
    raise exception 'La marca de cierre de una orden no se cambia (orden %, cierre %)', old.referencia_externa, old.cierre_mes;
  end if;
  return new;
end;
$$;
drop trigger if exists ordenes_cierre_inmutable on ordenes;
create trigger ordenes_cierre_inmutable before update of cierre_mes on ordenes
  for each row execute function ordenes_cierre_inmutable();

create table if not exists dropi_cierres (
  pais_id uuid not null references paises(id),
  mes date not null check (mes = date_trunc('month', mes)::date),
  cerrado_en timestamptz not null default now(),
  cerrado_por uuid,
  ordenes_marcadas integer not null default 0,
  entregadas integer not null default 0,
  devueltas integer not null default 0,
  siniestros integer not null default 0,
  /** El coste de productos entregados al cerrar (null = no se calculó: otro país o sin permiso). */
  coste_productos numeric(14, 2),
  /** El resumen del mes al cerrar (lo mismo que muestra Pedidos Dropi › Resumen). */
  resumen jsonb not null default '{}'::jsonb,
  primary key (pais_id, mes)
);
alter table dropi_cierres enable row level security;
comment on table dropi_cierres is 'Cada mes de Dropi cerrado y la foto de sus cifras (1052).';
revoke all on table dropi_cierres from anon, authenticated;
grant select, insert, update, delete on table dropi_cierres to service_role;

-- Lo que entraría al cierre de un mes y lo que no.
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
    select upper(btrim(x.estado)) as estado, x.cierre_mes, x.fecha, x.referencia_externa as ref
    from ordenes x
    where x.pais_id = p_pais and x.plataforma_id = (select id from dropi) and x.fecha <= (select dia from fin)
  ),
  sin as (
    select o.ref, s.cierre_mes as cierre_anotado, s.reclamo
    from o left join dropi_orden_seguimiento s on s.pais_id = p_pais and s.orden_referencia = o.ref
    where o.estado in ('SINIESTRO', 'INCAUTADO') and o.cierre_mes is null
  )
  select jsonb_build_object(
    'entregadas', (select count(*) from o where estado = 'ENTREGADO' and cierre_mes is null),
    'devueltas', (select count(*) from o where estado in ('DEVOLUCION', 'DEVOLUCION EN BODEGA') and cierre_mes is null),
    'siniestros_del_mes', (select count(*) from sin where cierre_anotado = p_mes),
    'siniestros_otro_mes', (select count(*) from sin where cierre_anotado is not null and cierre_anotado <> p_mes),
    'siniestros_sin_decidir', (select count(*) from sin where cierre_anotado is null),
    'en_camino', (select count(*) from o where cierre_mes is null and estado not in ('ENTREGADO', 'DEVOLUCION', 'DEVOLUCION EN BODEGA', 'SINIESTRO', 'INCAUTADO', 'CANCELADO', 'RECHAZADO', 'CANCELADO POR TRANSPORTADORA')),
    'viejas_sin_terminar', (select count(*) from o where cierre_mes is null and fecha < (now() at time zone 'America/Panama')::date - 30 and estado not in ('ENTREGADO', 'DEVOLUCION', 'DEVOLUCION EN BODEGA', 'SINIESTRO', 'INCAUTADO', 'CANCELADO', 'RECHAZADO', 'CANCELADO POR TRANSPORTADORA')),
    'ya_marcadas', (select count(*) from ordenes z where z.pais_id = p_pais and z.plataforma_id = (select id from dropi) and z.cierre_mes = p_mes)
  );
$$;

-- Cierra el mes: marca y guarda, todo o nada.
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
    where pais_id = p_pais and plataforma_id = v_dropi and cierre_mes is null and fecha <= v_fin
      and upper(btrim(estado)) in ('ENTREGADO', 'DEVOLUCION', 'DEVOLUCION EN BODEGA')
    returning upper(btrim(estado)) as estado
  )
  select count(*) filter (where estado = 'ENTREGADO'), count(*) filter (where estado <> 'ENTREGADO') into v_entregadas, v_devueltas from marcadas;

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

-- Los movimientos de billetera que llegaron después de cerrar el mes, de órdenes que quedaron en ese cierre.
create or replace function dropi_cierre_tardios(p_pais uuid, p_mes date)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with dropi as (select id from plataformas where nombre = 'Dropi'),
  cierre as (select (cerrado_en at time zone 'America/Panama')::date as dia from dropi_cierres where pais_id = p_pais and mes = p_mes),
  t as (
    select c.dropi_id, c.fecha, upper(c.tipo) as tipo, abs(c.monto) as monto, c.descripcion, c.orden_referencia_externa as ref, o.guia, upper(btrim(o.estado)) as estado
    from historial_cartera c
    join ordenes o on o.pais_id = c.pais_id and o.plataforma_id = c.plataforma_id and o.referencia_externa = c.orden_referencia_externa
    where c.pais_id = p_pais and c.plataforma_id = (select id from dropi)
      and o.cierre_mes = p_mes
      and c.fecha > (select dia from cierre)
  )
  select jsonb_build_object(
    'total', (select count(*) from t),
    'filas', coalesce((select jsonb_agg(to_jsonb(x)) from (select * from t order by fecha, dropi_id limit 300) x), '[]'::jsonb)
  );
$$;

revoke execute on function dropi_cierre_previo(uuid, date) from public, anon, authenticated;
revoke execute on function dropi_cerrar_mes(uuid, date, uuid, numeric, jsonb) from public, anon, authenticated;
revoke execute on function dropi_cierre_tardios(uuid, date) from public, anon, authenticated;
grant execute on function dropi_cierre_previo(uuid, date) to service_role;
grant execute on function dropi_cerrar_mes(uuid, date, uuid, numeric, jsonb) to service_role;
grant execute on function dropi_cierre_tardios(uuid, date) to service_role;
notify pgrst, 'reload schema';

-- Revisión: qué entraría hoy al cierre de septiembre de 2026 en Panamá (no cierra nada), y que la clave pública no puede cerrar.
select
  (select dropi_cierre_previo(p.id, date '2026-09-01') from paises p where p.codigo = 'PA') as previo_sep_2026_panama,
  has_function_privilege('anon', 'dropi_cerrar_mes(uuid, date, uuid, numeric, jsonb)', 'execute') as anon_puede_cerrar,
  has_table_privilege('anon', 'dropi_cierres', 'select') as anon_lee_cierres,
  (select count(*) from information_schema.columns where table_name = 'ordenes' and column_name = 'cierre_mes') as columna_cierre;
