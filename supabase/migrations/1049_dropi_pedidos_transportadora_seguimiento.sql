-- Pedidos Dropi › Pedidos (19 dic 2026, pedido de Hernán): las columnas nuevas de la pantalla.
-- 1. `ordenes.transportadora`: la transportadora de cada pedido (HL-EXPRESS, SERVIENTREGA…). Dropi ya la manda (`shipping_company`) pero no
--    se guardaba. Desde ahora la llena el cargador de pedidos; aquí se completa con la copia en bruto que ya está guardada
--    (`staging_ordenes_dropi`, la más reciente de cada pedido).
-- 2. `dropi_orden_seguimiento`: lo que anota una persona de cada orden —el día en que la devolución llegó a despacho y una observación—,
--    como el PRE-RESUMEN DEV. de la hoja. Una fila por orden. Solo el servidor (clave de servicio) toca los datos: RLS sin políticas.
-- Se puede correr dos veces. Reversa: supabase/rollbacks/1049_rollback.sql.

alter table ordenes add column if not exists transportadora text;
comment on column ordenes.transportadora is 'La transportadora del pedido en Dropi (shipping_company).';

update ordenes o
set transportadora = nullif(btrim(s.payload->>'shipping_company'), '')
from (
  select distinct on (cuenta_extraccion_id, payload->>'id') cuenta_extraccion_id, payload
  from staging_ordenes_dropi
  order by cuenta_extraccion_id, payload->>'id', id desc
) s
join cuentas_extraccion ce on ce.id = s.cuenta_extraccion_id
where ce.pais_id = o.pais_id
  and ce.plataforma_id = o.plataforma_id
  and s.payload->>'id' = o.referencia_externa
  and o.transportadora is null
  and nullif(btrim(s.payload->>'shipping_company'), '') is not null;

create table if not exists dropi_orden_seguimiento (
  pais_id uuid not null references paises(id),
  orden_referencia text not null,
  -- El día en que la devolución llegó a despacho (bodega nuestra).
  llego_despacho date,
  observacion text check (observacion is null or char_length(observacion) <= 1000),
  actualizado_por uuid,
  actualizado_en timestamptz not null default now(),
  primary key (pais_id, orden_referencia)
);

alter table dropi_orden_seguimiento enable row level security;
comment on table dropi_orden_seguimiento is 'Lo que se anota a mano de cada orden de Dropi: cuándo llegó la devolución a despacho y una observación (1049).';

notify pgrst, 'reload schema';

-- Revisión: transportadoras llenadas y la tabla creada sin acceso público.
select
  (select count(*) from ordenes where transportadora is not null) as ordenes_con_transportadora,
  (select count(*) from information_schema.tables where table_name = 'dropi_orden_seguimiento') as tabla_seguimiento,
  has_table_privilege('anon', 'dropi_orden_seguimiento', 'select') as anon_puede;
