-- Respaldo de los chats de iComfly (28 dic 2026, pedido de Jhokser): iComfly entrega los chats por páginas de 100 y no tiene un filtro de «no leídos», así que para ver todos
-- los que siguen sin leer (y no solo los más recientes) hay que recorrerlos todos. Un proceso programado los guarda aquí, uno por conversación y tienda, y la pantalla lee de
-- esta tabla. Solo WhatsApp. Se guarda lo mínimo para una lista: nombre, los 4 últimos dígitos del teléfono (para cruzarlo con su pedido), el último mensaje (recortado) y
-- el estado; nunca el teléfono completo. Solo el servidor la lee y la escribe (RLS sin políticas). Reversa: `supabase/rollbacks/1242_rollback.sql`.

create table if not exists tienda_chats_icomfly (
  id uuid primary key default gen_random_uuid(),
  tienda_id uuid not null references tiendas (id) on delete cascade,
  conversacion bigint not null,
  nombre text not null default '' check (char_length(nombre) <= 80),
  cola text check (cola is null or char_length(cola) <= 8),
  ultimo_texto text not null default '' check (char_length(ultimo_texto) <= 200),
  ultimo_en timestamptz,
  ultimo_de text check (ultimo_de is null or ultimo_de in ('cliente', 'ia', 'equipo')),
  sin_leer integer not null default 0 check (sin_leer >= 0),
  ia_apagada boolean not null default false,
  pide_humano boolean not null default false,
  visto_en timestamptz not null default now(),
  creado_en timestamptz not null default now()
);
alter table tienda_chats_icomfly enable row level security;
select espacio_proteger('tienda_chats_icomfly');
alter table tienda_chats_icomfly drop constraint if exists tienda_chats_icomfly_espacio_chat_key;
alter table tienda_chats_icomfly add constraint tienda_chats_icomfly_espacio_chat_key unique (workspace_id, tienda_id, conversacion);
create index if not exists tienda_chats_icomfly_sin_leer on tienda_chats_icomfly (tienda_id, ultimo_en desc) where sin_leer > 0;
create index if not exists tienda_chats_icomfly_ultimo on tienda_chats_icomfly (tienda_id, ultimo_en desc);
analyze tienda_chats_icomfly;

notify pgrst, 'reload schema';

select case
  when to_regclass('tienda_chats_icomfly') is not null
  then 'quedó: respaldo de los chats de iComfly'
  else 'NO quedó: revisa el error de arriba'
end as resultado;
