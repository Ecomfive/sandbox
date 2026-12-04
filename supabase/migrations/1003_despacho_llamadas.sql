-- 1003 · Panel del repartidor: las llamadas al cliente (pedido de Hernán, 4 dic 2026: «es importante llamar al cliente porque así sabe o recuerda
-- que pidió algo»). Cada llamada que marca el delivery queda con su resultado: «Me espera» (con la franja o la hora), «No contestó» (vuelve a salir
-- para llamar más tarde), «Pide otro día» o «No lo pidió». Con eso el panel ordena la ruta: primero los que lo esperan.
-- Solo la escribe el servidor (cliente de servicio, después de comprobar que el pedido es de su ruta): RLS activo y sin políticas.
-- Reversa: supabase/rollbacks/1003_rollback.sql. Se puede correr dos veces.

create table if not exists despacho_llamadas (
  id uuid primary key default gen_random_uuid(),
  item_id text not null,
  courier text not null,
  repartidor_id uuid,
  dia date not null,
  resultado text not null check (resultado in ('espera', 'no_contesto', 'otro_dia', 'no_pidio')),
  franja text check (franja is null or franja in ('manana', 'mediodia', 'tarde', 'hora')),
  hora text check (hora is null or hora ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  volver_a timestamptz,
  nota text check (nota is null or char_length(nota) <= 300),
  creado_en timestamptz not null default now()
);
alter table despacho_llamadas enable row level security;
create index if not exists despacho_llamadas_item on despacho_llamadas (item_id, creado_en desc);
create index if not exists despacho_llamadas_courier_dia on despacho_llamadas (courier, dia);

notify pgrst, 'reload schema';
