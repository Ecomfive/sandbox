-- Llamadas (19 dic 2026, pedido de Hernán): el registro de las llamadas a clientes que salen del sistema con la central de Zadarma del país («Llamar» en la ficha y junto al
-- chat). Al pulsar se anota quién llamó, a qué pedido y cuándo; lo que pasó (cuánto duró, si contestó) se completa después con el historial de Zadarma, porque todas las
-- asesoras usan la misma SIP y Zadarma no sabe quién fue.
-- Reversa: supabase/rollbacks/1056_rollback.sql

create table if not exists ven_llamadas (
  id uuid primary key default gen_random_uuid(),
  pais_codigo text not null,
  orden_id uuid references ven_ordenes(id) on delete set null,
  tienda_id uuid,
  numero_pedido text,
  telefono text not null,
  sip text,
  usuario_id uuid,
  usuario_nombre text,
  solicitada_en timestamptz not null default now(),
  -- solicitada: Zadarma aceptó la llamada (sonó el teléfono de la asesora); error: no la aceptó (ver `error`).
  estado text not null default 'solicitada' check (estado in ('solicitada', 'error')),
  error text,
  -- Lo que dice el historial de Zadarma de esa llamada (null mientras no aparezca).
  zadarma_id text,
  inicio timestamptz,
  duracion integer,
  disposicion text,
  costo numeric,
  sincronizada_en timestamptz,
  creada_en timestamptz not null default now()
);

create index if not exists ven_llamadas_orden on ven_llamadas (orden_id, solicitada_en desc);
create index if not exists ven_llamadas_pais on ven_llamadas (pais_codigo, solicitada_en desc);
create unique index if not exists ven_llamadas_zadarma on ven_llamadas (pais_codigo, zadarma_id) where zadarma_id is not null;

alter table ven_llamadas enable row level security;
revoke all on ven_llamadas from anon, authenticated;

-- Revisión: dice si quedó.
select case when to_regclass('public.ven_llamadas') is not null then 'sí' else 'no' end as tabla_lista;
