-- Gestión de IDs › Por publicar: productos «En espera» (21 dic 2026, pedido de Alcides: el champú de cebolla se trajo para Kenku y no se va a
-- publicar en Dropi por ahora). Una fila por producto, país y plataforma (plataforma null = todas las del país) con su motivo y, si se quiere,
-- hasta cuándo. Sacarlo de la espera no borra la fila: pone quitado_en. RLS sin políticas: solo el servidor la toca.
create table if not exists por_publicar_espera (
  id uuid primary key default gen_random_uuid(),
  sku_maestro_id uuid not null references skus_maestros(id) on delete cascade,
  pais_id uuid not null references paises(id) on delete cascade,
  plataforma text check (plataforma is null or plataforma in ('dropi', 'drop', 'effi', 'dunamixfy', 'droplatam')),
  motivo text not null check (length(btrim(motivo)) between 1 and 300),
  hasta date,
  creado_por uuid,
  creado_por_nombre text not null default '',
  creado_en timestamptz not null default now(),
  quitado_en timestamptz,
  quitado_por_nombre text
);

alter table por_publicar_espera enable row level security;

create unique index if not exists por_publicar_espera_vigente
  on por_publicar_espera (sku_maestro_id, pais_id, coalesce(plataforma, '*'))
  where quitado_en is null;

create index if not exists por_publicar_espera_pais on por_publicar_espera (pais_id) where quitado_en is null;
