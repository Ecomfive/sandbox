-- «Sobre el producto» en la ficha del pedido (1 dic 2026, pedido de Jhokser): la IA arma, una sola vez por producto, las preguntas que un cliente puede hacer con sus respuestas, a partir de
-- lo que dicen la tienda de Shopify (descripción e imágenes) e iComfly; los asesores la ven junto a los productos del pedido. Lo que las fuentes no dicen queda como «falta confirmar» y las
-- preguntas que los asesores hacen y la ficha no contesta quedan abiertas para que el equipo las responda.
-- RLS activado y sin políticas: solo el servidor, con la clave de servicio, toca estos datos.

create table if not exists producto_fichas_ia (
  sku_maestro_id uuid primary key references skus_maestros(id) on delete cascade,
  -- { resumen, preguntas: [{ pregunta, respuesta, origen }], faltan: [texto] }
  contenido jsonb not null,
  -- De dónde salió, en palabras: «Shopify · Kenku», «Imágenes · Oferfy»…
  fuentes text[] not null default '{}',
  modelo text,
  generado_en timestamptz not null default now(),
  generado_por uuid references perfiles(id) on delete set null,
  confirmada_por uuid references perfiles(id) on delete set null,
  confirmada_por_nombre text,
  confirmada_en timestamptz,
  actualizado_en timestamptz not null default now()
);

create table if not exists producto_preguntas (
  id uuid primary key default uuid_v7(),
  sku_maestro_id uuid not null references skus_maestros(id) on delete cascade,
  orden_id uuid references ven_ordenes(id) on delete set null,
  pregunta text not null check (char_length(pregunta) between 3 and 300),
  -- La respuesta que la IA sugirió (no confirmada).
  sugerencia text,
  estado text not null default 'abierta' check (estado in ('abierta', 'respondida', 'descartada')),
  respuesta text,
  creado_por uuid references perfiles(id) on delete set null,
  creado_por_nombre text,
  creado_en timestamptz not null default now(),
  respondido_por uuid references perfiles(id) on delete set null,
  respondido_por_nombre text,
  respondido_en timestamptz
);

create index if not exists producto_preguntas_sku_idx on producto_preguntas (sku_maestro_id, estado, creado_en desc);

alter table producto_fichas_ia enable row level security;
alter table producto_preguntas enable row level security;
