-- Mensajes del chat que no salieron y se siguen reintentando solos (31 dic 2026, pedido de Jhokser): hasta hoy, si un texto no salía, la cola vivía en la pestaña de quien lo escribió;
-- si cerraba la página o no volvía a abrir el sistema, el mensaje se perdía sin que nadie lo supiera. Ahora, cuando un envío falla (o la persona cierra la página con algo sin enviar),
-- queda aquí: el servidor lo reintenta solo (cada pocos minutos, hasta 24 horas, comprobando antes que no haya salido ya) y mientras no salga se ve marcado en el pedido y en las
-- listas. Solo textos (un archivo no se puede guardar). Se guarda el texto y el teléfono mientras el envío siga abierto; al terminar se borra el teléfono. Solo el servidor la lee y la
-- escribe (RLS sin políticas). Reversa: `supabase/rollbacks/1268_rollback.sql`.

create table if not exists tienda_chat_salida (
  id uuid primary key default gen_random_uuid(),
  clave text not null check (char_length(clave) between 8 and 80),
  tienda_id uuid not null references tiendas (id) on delete cascade,
  pedido_id uuid,
  conversacion bigint,
  telefono text check (telefono is null or char_length(telefono) <= 30),
  texto text not null check (char_length(texto) between 1 and 4000),
  cliente text check (cliente is null or char_length(cliente) <= 80),
  creado_por uuid,
  creado_por_nombre text check (creado_por_nombre is null or char_length(creado_por_nombre) <= 120),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'fallido', 'enviado', 'descartado')),
  intentos integer not null default 0 check (intentos >= 0),
  proximo_intento timestamptz not null default now(),
  ultimo_error text check (ultimo_error is null or char_length(ultimo_error) <= 400),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  terminado_en timestamptz,
  check (pedido_id is not null or conversacion is not null)
);
alter table tienda_chat_salida enable row level security;
select espacio_proteger('tienda_chat_salida');
alter table tienda_chat_salida drop constraint if exists tienda_chat_salida_espacio_clave_key;
alter table tienda_chat_salida add constraint tienda_chat_salida_espacio_clave_key unique (workspace_id, clave);
create index if not exists tienda_chat_salida_debidas on tienda_chat_salida (proximo_intento) where estado = 'pendiente';
create index if not exists tienda_chat_salida_abiertas on tienda_chat_salida (tienda_id, creado_en desc) where estado in ('pendiente', 'fallido');

notify pgrst, 'reload schema';

select case
  when to_regclass('tienda_chat_salida') is not null
  then 'quedó: mensajes del chat que se reintentan solos'
  else 'NO quedó: revisa el error de arriba'
end as resultado;
