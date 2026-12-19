-- Costa Rica (19 dic 2026, pedido de Hernán): el cambio de dirección de un pedido se hace desde la ficha. El sistema lo cambia solo en Shopify y en iComfly, pero
-- en Drop solo se puede cambiar desde su pestaña con la cuenta de dropshipper de la tienda («Actualizar en Drop», con la extensión «Ecomfive · Dropi»), como
-- «Aplicar en Dropi» de Gestión de IDs. Aquí queda cada cambio que falta pasar a Drop: pendiente, aplicado o con su error para reintentarlo.
-- Reversa: supabase/rollbacks/1053_rollback.sql

create table if not exists ven_cambios_drop (
  id uuid primary key default gen_random_uuid(),
  orden_id uuid not null references ven_ordenes(id) on delete cascade,
  tienda_id uuid references tiendas(id) on delete set null,
  -- El número del pedido en Shopify («NV2068»): con él se busca en Drop.
  numero text not null,
  -- Lo que tiene que quedar en Drop (nombres exactos de la lista de Drop).
  provincia text not null,
  canton text not null,
  distrito text,
  direccion text not null,
  -- pendiente | aplicado | error | reemplazado (llegó otro cambio del mismo pedido antes de pasarlo a Drop)
  estado text not null default 'pendiente' check (estado in ('pendiente', 'aplicado', 'error', 'reemplazado')),
  ultimo_error text,
  intentos integer not null default 0,
  creado_por uuid references perfiles(id) on delete set null,
  creado_por_nombre text,
  creado_en timestamptz not null default now(),
  aplicado_en timestamptz,
  aplicado_por_nombre text,
  actualizado_en timestamptz not null default now()
);

-- Un solo cambio abierto (pendiente o con error) por pedido: el nuevo reemplaza al anterior.
create unique index if not exists ven_cambios_drop_abierto_idx on ven_cambios_drop (orden_id) where estado in ('pendiente', 'error');
create index if not exists ven_cambios_drop_estado_idx on ven_cambios_drop (estado, creado_en);

alter table ven_cambios_drop enable row level security;
-- Solo el servidor (clave de servicio) lee y escribe: sin políticas para anon ni authenticated.
revoke all on ven_cambios_drop from anon, authenticated;

-- Revisión: dice si quedó.
select case when to_regclass('public.ven_cambios_drop') is not null then 'sí' else 'no' end as tabla_lista;
