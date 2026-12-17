-- Recepción, dañados y mermas (regla oficial de costeo de Ecomfive, vigente desde el 16 dic 2026; pedido de María José).
-- Una fila por cada cosa que llegó distinta a lo comprado o que se dañó: lo anota bodega (Recepción) o despacho (Defectuosos)
-- y, con el costo a la vista, Compras y Administración deciden si es merma o reclamo y lo que pasa al libro.
-- Bodega no ve costos: las columnas de dinero solo las lee la pantalla de Finanzas (Costos de producto › Mermas y reclamos).

create sequence if not exists wms_diferencias_numero_seq;

create table if not exists wms_diferencias (
  id uuid primary key default gen_random_uuid(),
  numero integer not null default nextval('wms_diferencias_numero_seq') unique,
  pais_id uuid references paises(id),
  fecha date not null default (now() at time zone 'America/Panama')::date,
  origen text not null check (origen in ('recepcion', 'despacho', 'devolucion', 'muestra')),
  motivo text not null check (motivo in ('lote_parcial', 'faltante', 'danado', 'de_mas', 'cambiado')),
  tienda text not null check (tienda in ('ECOMFIVE', 'Oferfy', 'Nuvo', 'Kenku', 'Clicksi')),
  sku_maestro_id uuid not null references skus_maestros(id),
  producto text not null,
  unidades integer not null check (unidades > 0 and unidades <= 1000000),
  descripcion text check (descripcion is null or length(descripcion) <= 600),
  pruebas jsonb not null default '[]'::jsonb,
  -- Clicksi: se le cobra, así que cada registro lleva sus pruebas.
  pedido text check (pedido is null or length(pedido) <= 60),
  guia text check (guia is null or length(guia) <= 80),
  transportista text check (transportista is null or length(transportista) <= 80),
  fecha_devolucion date,
  culpa_nuestra boolean not null default false,
  -- De dónde salió.
  compra_id uuid references wms_compras(id),
  compra_item_id uuid,
  compra_codigo text,
  bodega_id uuid references wms_bodegas(id),
  creado_por uuid,
  creado_por_nombre text,
  creado_en timestamptz not null default now(),
  -- Finanzas (no se manda a las pantallas de bodega).
  reclamo_resultado text check (reclamo_resultado is null or reclamo_resultado in ('repuso', 'desconto', 'no_respondio')),
  reclamo_nota text check (reclamo_nota is null or length(reclamo_nota) <= 600),
  reclamo_por_nombre text,
  reclamo_en timestamptz,
  costo_unitario numeric(14, 6),
  merma_aprobada_en timestamptz,
  merma_aprobada_por uuid,
  merma_aprobada_por_nombre text,
  movimiento_id uuid,
  en_libro_en timestamptz,
  cobrado_en timestamptz,
  cobrado_por_nombre text,
  anulado_en timestamptz,
  anulado_por_nombre text
);

create index if not exists wms_diferencias_pais_fecha on wms_diferencias (pais_id, fecha desc);
create index if not exists wms_diferencias_compra on wms_diferencias (compra_id) where compra_id is not null;
create index if not exists wms_diferencias_movimiento on wms_diferencias (movimiento_id) where movimiento_id is not null;

-- Solo el servidor (clave de servicio) toca la tabla: RLS encendido y sin políticas.
alter table wms_diferencias enable row level security;

-- Las fotos y los videos de prueba, en un almacén privado (se ven con enlaces temporales).
insert into storage.buckets (id, name, public, file_size_limit) values ('wms-diferencias', 'wms-diferencias', false, 52428800)
on conflict (id) do nothing;

notify pgrst, 'reload schema';

select 'quedó: wms_diferencias' as resultado, count(*) as registros from wms_diferencias;
