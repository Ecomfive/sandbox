-- 1218 · El CRM se pone al día solo con los pedidos que cambiaron (24 dic 2026).
--
-- `crm_sincronizar_ordenes()` corre después de cada lectura de Dropi y volvía a escribir TODOS los pedidos guardados de todos los países (65.779), hubieran
-- cambiado o no: la base cortaba la tarea por tiempo (18 de 23 lecturas de Panamá desde el 7 dic) y el CRM se quedaba con los estados viejos hasta que otra
-- lectura sí terminaba. Ahora mira solo las copias leídas desde la última vez que terminó bien y escribe solo lo que cambió. Si una lectura falla, la siguiente
-- recoge lo pendiente. Devuelve cuántos pedidos eran nuevos o cambiaron (antes, el total).
-- No borra ni cambia pedidos. El «on conflict (plataforma_id, pais_id, orden_externa)» queda igual a propósito: la 1207 (espacios) lo busca con ese texto.
-- Se puede correr dos veces. Reversa: supabase/rollbacks/1218_rollback.sql.

create index if not exists staging_ordenes_dropi_creado_idx on staging_ordenes_dropi (creado_en);
create index if not exists crm_ordenes_actualizado_idx on crm_ordenes (actualizado_en);

create or replace function crm_sincronizar_ordenes() returns integer
language plpgsql as $$
declare
  tocados integer;
  -- Desde la última vez que terminó bien (si falla, no queda nada escrito y la fecha no avanza), con una hora de margen por si otra lectura estaba guardando a la vez.
  v_desde timestamptz := coalesce((select max(actualizado_en) from crm_ordenes) - interval '1 hour', '-infinity');
begin
  create temp table crm_tmp_ult on commit drop as
  select distinct on (c.pais_id, (s.payload ->> 'id')::bigint)
    c.pais_id, c.plataforma_id, (s.payload ->> 'id')::bigint as orden_externa, s.payload
  from staging_ordenes_dropi s
  join cuentas_extraccion c on c.id = s.cuenta_extraccion_id
  where s.payload ->> 'id' ~ '^\d+$' and c.pais_id is not null and s.creado_en > v_desde
  order by c.pais_id, (s.payload ->> 'id')::bigint, s.creado_en desc;

  insert into crm_ordenes (plataforma_id, pais_id, orden_externa, usuario_externo, tienda_externa, tienda_nombre, estado, fecha, total, transportadora)
  select plataforma_id, pais_id, orden_externa,
    payload ->> 'user_id', payload ->> 'shop_id', payload -> 'shop' ->> 'name',
    coalesce(payload ->> 'status', ''), (payload ->> 'created_at')::timestamp,
    coalesce((payload ->> 'total_order')::numeric, 0), payload ->> 'shipping_company'
  from crm_tmp_ult
  where payload ->> 'created_at' is not null
  on conflict (plataforma_id, pais_id, orden_externa) do update set
    usuario_externo = excluded.usuario_externo, tienda_externa = excluded.tienda_externa,
    tienda_nombre = excluded.tienda_nombre, estado = excluded.estado, fecha = excluded.fecha,
    total = excluded.total, transportadora = excluded.transportadora, actualizado_en = now()
  where (crm_ordenes.usuario_externo, crm_ordenes.tienda_externa, crm_ordenes.tienda_nombre, crm_ordenes.estado, crm_ordenes.fecha, crm_ordenes.total, crm_ordenes.transportadora)
    is distinct from (excluded.usuario_externo, excluded.tienda_externa, excluded.tienda_nombre, excluded.estado, excluded.fecha, excluded.total, excluded.transportadora);
  get diagnostics tocados = row_count;

  insert into crm_ordenes_items (orden_id, linea, producto, sku, precio, producto_id)
  select o.id, d.linea::integer, d.item -> 'product' ->> 'name', d.item -> 'product' ->> 'sku',
    (d.item -> 'product' ->> 'sale_price')::numeric,
    case
      when d.item ->> 'product_id' ~ '^\d{1,15}$' then (d.item ->> 'product_id')::bigint
      when d.item -> 'product' ->> 'id' ~ '^\d{1,15}$' then (d.item -> 'product' ->> 'id')::bigint
    end
  from crm_tmp_ult u
  join crm_ordenes o on o.plataforma_id = u.plataforma_id and o.pais_id = u.pais_id and o.orden_externa = u.orden_externa
  cross join lateral jsonb_array_elements(coalesce(u.payload -> 'orderdetails', '[]'::jsonb)) with ordinality as d(item, linea)
  on conflict (orden_id, linea) do update set producto = excluded.producto, sku = excluded.sku, precio = excluded.precio,
    producto_id = excluded.producto_id
  where (crm_ordenes_items.producto, crm_ordenes_items.sku, crm_ordenes_items.precio, crm_ordenes_items.producto_id)
    is distinct from (excluded.producto, excluded.sku, excluded.precio, excluded.producto_id);

  return tocados;
end;
$$;

-- La corre una vez con lo que haya pendiente.
select crm_sincronizar_ordenes();

notify pgrst, 'reload schema';

-- Revisión: `funcion_ok` e `indices_ok` deben decir «true»; `pedidos_sin_poner_al_dia` debe ser 0.
with ultima as (
  select distinct on (c.pais_id, s.payload ->> 'id') c.pais_id, c.plataforma_id, (s.payload ->> 'id')::bigint as orden_externa, coalesce(s.payload ->> 'status', '') as estado
  from staging_ordenes_dropi s join cuentas_extraccion c on c.id = s.cuenta_extraccion_id
  where s.payload ->> 'id' ~ '^\d+$' and c.pais_id is not null and s.payload ->> 'created_at' is not null
  order by c.pais_id, s.payload ->> 'id', s.creado_en desc
)
select
  (select prosrc like '%v_desde%' and prosrc like '%is distinct from%' from pg_proc where proname = 'crm_sincronizar_ordenes' and pronamespace = 'public'::regnamespace) as funcion_ok,
  (select count(*) = 2 from pg_indexes where schemaname = 'public' and indexname in ('staging_ordenes_dropi_creado_idx', 'crm_ordenes_actualizado_idx')) as indices_ok,
  (select count(*) from crm_ordenes) as pedidos_en_el_crm,
  (select count(*) from ultima u left join crm_ordenes o on o.plataforma_id = u.plataforma_id and o.pais_id = u.pais_id and o.orden_externa = u.orden_externa
    where o.id is null or o.estado <> u.estado) as pedidos_sin_poner_al_dia;
