-- Aviso de días festivos (17 dic 2026, pedido de Jhokser). A principio de año el sistema le manda por correo a cada persona marcada los días festivos de su país
-- (por ahora Panamá, Venezuela y Chile), con el calendario para importar en Google Calendar.
-- 1) `perfiles.festivos_pais`: el país de esa persona para el aviso (PA, VE o CL); vacío = no recibe el aviso. Se elige en Configuración › «Días festivos».
-- 2) `festivos_envios`: a quién ya se le mandó el de cada año (una vez por persona y año), con el país y la fecha. Con RLS y sin políticas: solo el servidor.
-- Se puede correr más de una vez. Reversa: supabase/rollbacks/1038_rollback.sql

alter table perfiles add column if not exists festivos_pais text check (festivos_pais is null or festivos_pais in ('PA', 'VE', 'CL'));

create table if not exists festivos_envios (
  perfil_id uuid not null references perfiles (id) on delete cascade,
  anio integer not null check (anio between 2000 and 2100),
  pais text not null check (pais in ('PA', 'VE', 'CL')),
  enviado_en timestamptz not null default now(),
  primary key (perfil_id, anio)
);
alter table festivos_envios enable row level security;

notify pgrst, 'reload schema';
