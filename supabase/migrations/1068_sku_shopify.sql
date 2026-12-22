-- SKU y código de barras automáticos en Shopify (22 dic 2026, pedido de Jhokser).
--   · tiendas.actualiza_sku: interruptor por tienda (apagado de entrada; lo enciende un administrador en Tiendas Shopify › Productos).
--   · tienda_sku_cambios: cada cambio escrito en Shopify con lo que había antes, para verlo y deshacerlo. Solo la usa el servidor.
-- Reversa: supabase/rollbacks/1068_rollback.sql

alter table tiendas add column if not exists actualiza_sku boolean not null default false;

create table if not exists tienda_sku_cambios (
  id uuid primary key default uuid_v7(),
  tienda_id uuid not null references tiendas (id) on delete cascade,
  shopify_producto_id bigint not null,
  shopify_variante_id bigint not null,
  nombre text not null,
  sku_antes text,
  sku_despues text,
  barras_antes text,
  barras_despues text,
  origen text not null check (origen in ('manual', 'automatico')),
  usuario_id uuid,
  usuario_nombre text,
  error text,
  creado_en timestamptz not null default now(),
  deshecho_en timestamptz,
  deshecho_por_nombre text
);

create index if not exists tienda_sku_cambios_tienda on tienda_sku_cambios (tienda_id, creado_en desc);

alter table tienda_sku_cambios enable row level security;
