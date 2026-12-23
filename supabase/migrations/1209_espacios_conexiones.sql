-- Multiinquilino · conexiones y tareas de cada espacio (22 dic 2026). Requiere la 1208.
-- `espacio_conexiones`: las claves con las que un espacio NUEVO se conecta a Shopify, WhatsApp, Meta, Monday, IA… Cada una va cifrada por el servidor (AES-256-GCM con
--   INTEGRACIONES_TOKEN_KEY) y atada a su espacio y a su nombre. Las del Espacio 1 siguen donde están (variables de Vercel): aquí no se guardan.
-- `espacio_tareas`: qué tareas automáticas tiene encendidas cada espacio nuevo. Nace sin ninguna.
-- No toca nada de lo que ya existe. Reversa: supabase/rollbacks/1209_rollback.sql (borra las claves guardadas de los espacios nuevos).

create table if not exists espacio_conexiones (
  id uuid primary key default gen_random_uuid(),
  servicio text not null check (servicio ~ '^[a-z0-9-]{2,40}$'),
  -- La tienda, el número o el país cuando el servicio se conecta varias veces; '' si solo hay una.
  cual text not null default '' check (length(cual) <= 40),
  -- El mismo nombre que tendría la variable en Vercel (SHOPIFY_…_CLIENT_ID, MONDAY_API_TOKEN…).
  variable text not null check (variable ~ '^[A-Z][A-Z0-9_]{2,79}$'),
  valor_cifrado text not null,
  -- Para saber de qué espacio es un aviso que llega de afuera («shopify:tienda.myshopify.com», «whatsapp:50761234567»).
  ruta text,
  actualizado_por uuid references perfiles(id) on delete set null,
  actualizado_en timestamptz not null default now()
);
select espacio_proteger('espacio_conexiones');
create unique index if not exists espacio_conexiones_variable_idx on espacio_conexiones (workspace_id, variable);
-- A propósito para TODOS los espacios: una misma tienda o un mismo número no puede estar en dos.
create unique index if not exists espacio_conexiones_ruta_idx on espacio_conexiones (ruta) where ruta is not null;
alter table espacio_conexiones drop constraint if exists espacio_conexiones_no_principal;
alter table espacio_conexiones add constraint espacio_conexiones_no_principal check (workspace_id <> '00000000-0000-4000-8000-000000000001');

create table if not exists espacio_tareas (
  id uuid primary key default gen_random_uuid(),
  tarea text not null check (tarea ~ '^[a-z0-9-]{2,40}$'),
  activa boolean not null default false,
  ultima_en timestamptz,
  ultimo_ok boolean,
  actualizado_por uuid references perfiles(id) on delete set null,
  actualizado_en timestamptz not null default now()
);
select espacio_proteger('espacio_tareas');
create unique index if not exists espacio_tareas_tarea_idx on espacio_tareas (workspace_id, tarea);
alter table espacio_tareas drop constraint if exists espacio_tareas_no_principal;
alter table espacio_tareas add constraint espacio_tareas_no_principal check (workspace_id <> '00000000-0000-4000-8000-000000000001');

revoke all on espacio_conexiones, espacio_tareas from anon, authenticated;
grant all on espacio_conexiones, espacio_tareas to service_role;
grant select, insert, update, delete on espacio_conexiones, espacio_tareas to app_espacio;
notify pgrst, 'reload schema';

-- Revisión: las cuatro líneas deben decir «ok».
select 'tablas creadas' as comprobacion, case when to_regclass('public.espacio_conexiones') is not null and to_regclass('public.espacio_tareas') is not null then 'ok' else 'FALTA' end as estado
union all select 'cada una separada por espacio', case when (select count(*) from pg_policies where schemaname = 'public' and tablename in ('espacio_conexiones', 'espacio_tareas') and policyname = 'espacio') = 2 then 'ok' else 'FALTA' end
union all select 'nadie las lee desde el navegador', case when not has_table_privilege('anon', 'public.espacio_conexiones', 'select') and not has_table_privilege('authenticated', 'public.espacio_conexiones', 'select') then 'ok' else 'REVISAR' end
union all select 'empiezan vacías', case when (select count(*) from espacio_conexiones) + (select count(*) from espacio_tareas) = 0 then 'ok' else 'YA HABÍA DATOS (normal si se corre otra vez)' end;
