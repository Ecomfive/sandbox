-- Reportería de pedidos, las cuatro fases (22 dic 2026, pedido del equipo de administración; 19 puntos).
-- 1) Acceso: solo el equipo de seguimiento y control (edita a mano) y quien concilia (solo la acreditación). Se quita el permiso de los demás; los
--    roles que administran el sistema quedan en solo lectura, porque Administración autoriza los cambios de un pedido con el ciclo cerrado.
--    Lo que había queda en `rep_permisos_respaldo` (la reversa lo devuelve).
-- 2) Acreditación, pago anticipado y cierre del mes en el pedido; la cantidad vigente de cada línea (Shopify la baja al editar el pedido).
-- 3) El motivo de cada cambio a mano, las observaciones con responsable, las autorizaciones y los archivos de Servientrega (prefactura y pagos).
-- Tablas nuevas con RLS y sin políticas: solo el servidor. Se puede correr más de una vez. Reversa: supabase/rollbacks/1076_rollback.sql

-- ── 1. Acceso ──
create table if not exists rep_permisos_respaldo (
  origen text not null check (origen in ('rol', 'persona')),
  id uuid not null,
  nivel text not null,
  creado_en timestamptz not null default now(),
  primary key (origen, id)
);
alter table rep_permisos_respaldo enable row level security;

do $$
begin
  -- Solo la primera vez: volver a correr la migración no quita los permisos que se hayan dado después.
  if not exists (select 1 from rep_permisos_respaldo) then
    insert into rep_permisos_respaldo (origen, id, nivel)
      select 'rol', rol_id, case when solo_lectura then 'lectura' else 'edicion' end from permisos_rol where modulo = 'tienda-reporteria';
    insert into rep_permisos_respaldo (origen, id, nivel)
      select 'persona', perfil_id, nivel from permisos_persona where modulo = 'tienda-reporteria';

    delete from permisos_rol pr
      where pr.modulo = 'tienda-reporteria'
        and not exists (select 1 from permisos_rol u where u.rol_id = pr.rol_id and u.modulo = 'usuarios' and not u.solo_lectura);
    update permisos_rol set solo_lectura = true where modulo = 'tienda-reporteria';
    delete from permisos_persona where modulo = 'tienda-reporteria';

    insert into permisos_persona (perfil_id, modulo, nivel)
      select id, 'tienda-reporteria', 'edicion' from perfiles where nombre ilike 'Maryelis Torres%' and activo
      on conflict (perfil_id, modulo) do update set nivel = 'edicion';
  end if;
end $$;

-- ── 2. El pedido ──
alter table ven_ordenes
  add column if not exists acreditado_en date,
  add column if not exists acreditado_banco text check (acreditado_banco is null or length(acreditado_banco) <= 80),
  add column if not exists acreditado_referencia text check (acreditado_referencia is null or length(acreditado_referencia) <= 80),
  add column if not exists acreditado_por text,
  add column if not exists pago_anticipado_en timestamptz,
  add column if not exists pago_anticipado_por text,
  add column if not exists cierre_mes text check (cierre_mes is null or cierre_mes ~ '^CIERRE [A-Z]{3}-[0-9]{4}$'),
  add column if not exists cierre_en timestamptz,
  add column if not exists cierre_por text;
create index if not exists ven_ordenes_cierre on ven_ordenes (unidad_id, cierre_mes) where cierre_mes is not null;

alter table ven_orden_lineas add column if not exists cantidad_vigente numeric(12, 2) check (cantidad_vigente is null or cantidad_vigente >= 0);
alter table ven_orden_ediciones add column if not exists motivo text check (motivo is null or length(motivo) <= 500);
alter table ven_orden_ediciones add column if not exists autorizado_por text;

-- ── 3. Observaciones, autorizaciones y archivos ──
create table if not exists rep_observaciones (
  id uuid primary key default gen_random_uuid(),
  orden_id uuid not null references ven_ordenes(id) on delete cascade,
  -- Del pedido o de su depósito.
  sobre text not null default 'pedido' check (sobre in ('pedido', 'deposito')),
  responsable text not null check (responsable in ('seguimiento', 'conciliacion', 'atc', 'despacho')),
  texto text not null check (length(texto) between 1 and 1000),
  creado_por uuid references perfiles(id) on delete set null,
  creado_por_nombre text,
  creado_en timestamptz not null default now(),
  respuesta text check (respuesta is null or length(respuesta) <= 1000),
  respondida_por_nombre text,
  respondida_en timestamptz,
  resuelta_en timestamptz,
  resuelta_por_nombre text
);
create index if not exists rep_observaciones_orden on rep_observaciones (orden_id);
create index if not exists rep_observaciones_abiertas on rep_observaciones (responsable, creado_en desc) where resuelta_en is null;
alter table rep_observaciones enable row level security;

create table if not exists rep_autorizaciones (
  id uuid primary key default gen_random_uuid(),
  orden_id uuid not null references ven_ordenes(id) on delete cascade,
  campo text not null,
  antes text,
  valor jsonb,
  motivo text not null check (length(motivo) between 3 and 500),
  pedido_por uuid references perfiles(id) on delete set null,
  pedido_por_nombre text,
  pedido_en timestamptz not null default now(),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'autorizada', 'rechazada')),
  resuelto_por_nombre text,
  resuelto_en timestamptz
);
create unique index if not exists rep_autorizaciones_una on rep_autorizaciones (orden_id, campo) where estado = 'pendiente';
alter table rep_autorizaciones enable row level security;

create table if not exists rep_cargas (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('prefactura', 'pagos')),
  archivo text not null check (length(archivo) between 1 and 200),
  filas integer not null default 0,
  nuevas integer not null default 0,
  total numeric(14, 2) not null default 0,
  subido_por uuid references perfiles(id) on delete set null,
  subido_por_nombre text,
  subido_en timestamptz not null default now()
);
alter table rep_cargas enable row level security;

-- Cada cobro de la prefactura de Servientrega. La huella evita contar dos veces la misma fila si el archivo se vuelve a subir.
create table if not exists rep_prefactura (
  id uuid primary key default gen_random_uuid(),
  carga_id uuid references rep_cargas(id) on delete set null,
  guia text not null check (guia ~ '^[0-9A-Z-]{4,40}$'),
  numero_pedido text check (numero_pedido is null or length(numero_pedido) <= 40),
  fecha date,
  concepto text check (concepto is null or length(concepto) <= 120),
  valor numeric(12, 2) not null check (valor >= 0),
  huella text not null unique,
  creado_en timestamptz not null default now()
);
create index if not exists rep_prefactura_guia on rep_prefactura (guia);
create index if not exists rep_prefactura_pedido on rep_prefactura (numero_pedido) where numero_pedido is not null;
alter table rep_prefactura enable row level security;

notify pgrst, 'reload schema';

-- Revisión: quién quedó con la Reportería. Debe salir Maryelis Torres con «edicion»; a las demás personas del equipo y a quien concilia se les da en
-- Usuarios y roles › Permisos propios («Reportería de pedidos» y «Reportería: acreditar pagos»).
select p.nombre, pp.modulo, pp.nivel
from permisos_persona pp join perfiles p on p.id = pp.perfil_id
where pp.modulo in ('tienda-reporteria', 'tienda-reporteria-acreditar')
union all
select 'Rol: ' || r.nombre, pr.modulo, case when pr.solo_lectura then 'lectura' else 'edicion' end
from permisos_rol pr join roles r on r.id = pr.rol_id
where pr.modulo in ('tienda-reporteria', 'tienda-reporteria-acreditar')
order by 1;
