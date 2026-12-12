-- Gestión de tienda › motivos de anulación propios (12 dic 2026, pedido de Jhokser: una asesora creó en Shopify una etiqueta de motivo nueva y no salía en el
-- sistema; «que se puedan crear desde el sistema cuando ninguno coincida con la cancelación»). Los 12 motivos del manual siguen en el código; aquí quedan los
-- que el equipo crea desde «Cancelar pedido». Shopify no tiene una lista de etiquetas: el motivo existe allá desde el primer pedido que lo lleva (al cancelar con él).
-- Las etiquetas «MOT-…» que ya están en pedidos de Shopify salen solas en la lista, sin pasar por esta tabla.
-- RLS activado y sin políticas: solo el servidor. Se puede correr de nuevo sin efecto. Reversa: supabase/rollbacks/0391_rollback.sql
create table if not exists tienda_motivos_anulacion (
  etiqueta text primary key check (etiqueta ~ '^MOT-[A-Z0-9]+(-[A-Z0-9]+)*$' and char_length(etiqueta) <= 40),
  cuando text not null check (char_length(cuando) between 5 and 160),
  activo boolean not null default true,
  creado_por uuid references perfiles (id) on delete set null,
  creado_por_nombre text,
  creado_en timestamptz not null default now()
);
alter table tienda_motivos_anulacion enable row level security;

notify pgrst, 'reload schema';
