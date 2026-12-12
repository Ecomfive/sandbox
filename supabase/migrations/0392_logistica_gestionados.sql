-- Logística › «Gestionado» (12 dic 2026, pedido de Jhokser): una marca por pedido para sacarlo de las listas de pendientes de Logística
-- (rechazados, anulados, en ruta, sin movimiento…) cuando ya se gestionó, aunque no se haya recibido. Guarda quién, cuándo y qué se hizo, y cómo
-- estaba el pedido (`huella`): si Monday o Servientrega lo cambian después, vuelve a la lista. Solo el servidor la toca.

create table if not exists public.tienda_logistica_gestion (
  orden_id uuid primary key references public.ven_ordenes(id) on delete cascade,
  gestionada_en timestamptz not null default now(),
  gestionada_por uuid,
  gestionada_por_nombre text,
  nota text check (nota is null or char_length(nota) <= 300),
  huella text check (huella is null or char_length(huella) <= 120)
);

alter table public.tienda_logistica_gestion enable row level security;

notify pgrst, 'reload schema';
