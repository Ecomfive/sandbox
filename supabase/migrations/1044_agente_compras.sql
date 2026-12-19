-- Agente de Compras, etapa 1 (19 dic 2026): cada mañana mira lo que se vende en Dropi, lo compara con el stock y con lo que viene en
-- compras abiertas, y avisa qué comprar ANTES de que se agote. En esta etapa solo observa y reporta: no escribe en Compras.
-- Los avisos «Para ti» al equipo arrancan APAGADOS (parámetro `avisar`): un administrador mira primero lo que encuentra y los enciende.
-- Es el primer agente: las tablas son genéricas (columna `agente`) para que los siguientes usen la misma bitácora.
--
--   agente_config       un renglón por agente: si está activo y sus parámetros (países, margen de seguridad, cobertura…).
--   agente_ejecuciones  cada corrida: cuándo, con qué datos, cuánto tardó y qué resumió.
--   agente_acciones     cada cosa que hizo o decidió en una corrida (un renglón por producto avisado, aviso de datos viejos…).
--   agente_alertas      el estado vivo de cada aviso por producto, para no repetir el mismo todos los días.
--
-- RLS activado y sin políticas (solo el servidor, con la clave de servicio, toca los datos).

create table if not exists agente_config (
  agente text primary key,
  activo boolean not null default true,
  parametros jsonb not null default '{}'::jsonb,
  actualizado_en timestamptz not null default now(),
  actualizado_por uuid references perfiles(id) on delete set null
);
alter table agente_config enable row level security;

insert into agente_config (agente, activo, parametros)
values ('compras', true, '{"paises": ["PA"], "margen_dias": 7, "cobertura_dias": 30, "plazo_defecto_dias": 45, "avisar": false}'::jsonb)
on conflict (agente) do nothing;

create table if not exists agente_ejecuciones (
  id uuid primary key default uuid_v7(),
  agente text not null,
  pais_id uuid references paises(id) on delete set null,
  origen text not null default 'cron' check (origen in ('cron', 'manual')),
  iniciada_en timestamptz not null default now(),
  terminada_en timestamptz,
  -- ok: corrió y todo normal · con_avisos: corrió y encontró productos por comprar · datos_viejos: no decidió porque las ventas están
  -- desactualizadas · error: falló · apagado: está desactivado
  estado text not null default 'ok' check (estado in ('ok', 'con_avisos', 'datos_viejos', 'error', 'apagado')),
  datos_al date,
  resumen text,
  metricas jsonb not null default '{}'::jsonb,
  error text
);
create index if not exists agente_ejecuciones_recientes on agente_ejecuciones (agente, iniciada_en desc);
alter table agente_ejecuciones enable row level security;

create table if not exists agente_acciones (
  id uuid primary key default uuid_v7(),
  ejecucion_id uuid not null references agente_ejecuciones(id) on delete cascade,
  agente text not null,
  -- aviso_nuevo · aviso_subio · aviso_sigue · aviso_cerrado · datos_viejos · notificacion · resumen_ia · error
  tipo text not null,
  clave text,
  titulo text not null,
  detalle text,
  datos jsonb not null default '{}'::jsonb,
  creado_en timestamptz not null default now()
);
create index if not exists agente_acciones_ejecucion on agente_acciones (ejecucion_id, creado_en);
alter table agente_acciones enable row level security;

create table if not exists agente_alertas (
  id uuid primary key default uuid_v7(),
  agente text not null,
  pais_id uuid not null references paises(id) on delete cascade,
  clave text not null,
  sku_maestro_id uuid references skus_maestros(id) on delete set null,
  nombre text not null,
  -- urgente: se agota antes de que llegue una compra nueva · pedir: hay que pedir ya · vigilar: todavía alcanza, pero cerca
  nivel text not null check (nivel in ('urgente', 'pedir', 'vigilar')),
  nivel_avisado text check (nivel_avisado in ('urgente', 'pedir', 'vigilar')),
  estado text not null default 'abierta' check (estado in ('abierta', 'cerrada')),
  datos jsonb not null default '{}'::jsonb,
  abierta_en timestamptz not null default now(),
  actualizada_en timestamptz not null default now(),
  cerrada_en timestamptz,
  unique (agente, pais_id, clave)
);
create index if not exists agente_alertas_abiertas on agente_alertas (agente, pais_id) where estado = 'abierta';
alter table agente_alertas enable row level security;

-- Revisión: dice si quedó todo.
select
  (select count(*) from agente_config where agente = 'compras') as config_compras,
  to_regclass('agente_ejecuciones') is not null as tabla_ejecuciones,
  to_regclass('agente_acciones') is not null as tabla_acciones,
  to_regclass('agente_alertas') is not null as tabla_alertas,
  (select relrowsecurity from pg_class where oid = 'agente_alertas'::regclass) as rls_alertas;
