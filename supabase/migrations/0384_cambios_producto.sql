-- Pedidos de tienda › Generar cambio de producto (2 dic 2026, pedido de Beatriz; prototipo aprobado: https://claude.ai/artifact/7Uv3GKhBtTdJ7BXhjUzPzt).
--
-- Desde la ficha de un pedido entregado, la asesora cambia un producto por otro del mismo precio (o el mismo, o otra variante). Se crea el «pedido de
-- cambio» #1987-C1, con su propio ticket, que despacho entrega y en el que retira el original. El pedido de Shopify no se toca: el cambio vive aquí.
--   * Un cambio por pedido; un segundo (C2) solo por envío equivocado. Máximo 2.
--   * Motivo: defecto de fábrica, llegó dañado, envío equivocado o cantidad incorrecta → lo cubre la tienda (solo si llegó así). Solicitud del cliente
--     → el cliente paga un envío por el cambio, ida y vuelta ($3.50 ciudad, $6.50 interior), más $6.50 si lo abrió o usó. Envío equivocado que el
--     cliente abrió: $6.50 sin envío. El cobro queda guardado al crear el cambio.
--   * Inventario: la bodega de la tienda (`ven_tiendas_conexion`) o, si no tiene, Despacho de Panamá. Al crear se reserva el producto nuevo; al salir se
--     descuenta; si se cancela antes de salir, se libera. El retiro en buen estado vuelve al inventario; dañado entra y queda en Defectuosos.
--   * También se crea la solicitud en Cambios y reembolsos (`mon_postventa`) con el número #1987-C1: desde ahí despacho la programa en Envíos Delivery
--     (forma de pago CAMBIO) y al entregarse pasa a Hecho, como cualquier cambio.
--
-- Solo el servidor lee y escribe (RLS sin políticas). Se puede correr de nuevo sin efecto. Reversa: supabase/rollbacks/0384_rollback.sql

create table if not exists ven_cambios (
  id uuid primary key default uuid_v7(),
  orden_id uuid not null references ven_ordenes(id) on delete cascade,
  unidad_id uuid not null references fin_unidades(id),
  secuencia smallint not null check (secuencia between 1 and 2),
  numero text not null check (numero ~ '^#?[A-Z0-9]{1,20}-C[12]$'),
  tipo text not null check (tipo in ('mismo', 'variante', 'otro')),
  motivo text not null check (motivo in ('fabrica', 'danado', 'equivocado', 'cantidad', 'cliente')),
  -- Lo que se cambia (una línea del pedido original) y lo que se entrega.
  linea smallint not null,
  original_producto text not null check (char_length(original_producto) between 1 and 300),
  original_sku_maestro_id uuid references skus_maestros(id) on delete set null,
  original_cantidad numeric(12, 2) not null check (original_cantidad > 0),
  nuevo_producto text not null check (char_length(nuevo_producto) between 1 and 300),
  nuevo_variante_id uuid references tienda_variantes(id) on delete set null,
  nuevo_sku_maestro_id uuid references skus_maestros(id) on delete set null,
  nuevo_cantidad numeric(12, 2) not null check (nuevo_cantidad > 0),
  precio numeric(12, 2) check (precio is null or precio >= 0),
  retira boolean not null,
  abierto boolean not null default false,
  zona text check (zona is null or zona in ('ciudad', 'interior')),
  cobro_envio numeric(12, 2) not null default 0 check (cobro_envio >= 0),
  cobro_abierto numeric(12, 2) not null default 0 check (cobro_abierto >= 0),
  fuera_de_plazo boolean not null default false,
  nota text check (nota is null or char_length(nota) <= 500),
  -- por_despachar → despachado (salió: con el reparto o con guía) o cancelado. Entregado se lee del reparto o de la guía, no se marca a mano.
  estado text not null default 'por_despachar' check (estado in ('por_despachar', 'despachado', 'cancelado')),
  guia text check (guia is null or guia ~ '^[0-9A-Za-z-]{4,30}$'),
  bodega_id uuid references wms_bodegas(id) on delete set null,
  stock_reservado boolean not null default false,
  stock_descontado boolean not null default false,
  despachado_en timestamptz,
  despachado_por uuid references perfiles(id) on delete set null,
  -- El original que vuelve: bueno (al inventario), danado (Defectuosos) o no_vino (se queda con el cliente: es la pérdida).
  retiro_estado text check (retiro_estado is null or retiro_estado in ('bueno', 'danado', 'no_vino')),
  retiro_en timestamptz,
  retiro_por uuid references perfiles(id) on delete set null,
  postventa_item_id text references mon_postventa(item_id) on delete set null,
  creado_por uuid references perfiles(id) on delete set null,
  creado_por_nombre text,
  creado_en timestamptz not null default now(),
  cancelado_en timestamptz,
  cancelado_por uuid references perfiles(id) on delete set null,
  cancelado_motivo text check (cancelado_motivo is null or char_length(cancelado_motivo) <= 300)
);
-- Un C1 y un C2 por pedido entre los que no están cancelados (un cambio cancelado deja libre su número).
create unique index if not exists ven_cambios_secuencia on ven_cambios (orden_id, secuencia) where estado <> 'cancelado';
create unique index if not exists ven_cambios_numero on ven_cambios (unidad_id, numero) where estado <> 'cancelado';
create index if not exists ven_cambios_abiertos on ven_cambios (unidad_id, creado_en desc) where estado <> 'cancelado';
create index if not exists ven_cambios_postventa on ven_cambios (postventa_item_id) where postventa_item_id is not null;
alter table ven_cambios enable row level security;
comment on table ven_cambios is 'Pedidos de cambio de producto (#1987-C1) creados desde la ficha del pedido de tienda. Solo el servidor.';

notify pgrst, 'reload schema';

-- Revisión: debe decir «ven_cambios: ok» y 0 filas.
select 'ven_cambios: ' || case when to_regclass('public.ven_cambios') is not null then 'ok' else 'FALTA' end as revision,
       (select count(*) from ven_cambios) as filas;
