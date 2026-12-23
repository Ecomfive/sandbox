-- Despacho › pistoleo y guías de Servientrega (22 dic 2026, punto 13 del pedido de Reportería de pedidos). Despacho pistolea cada pedido que sale o
-- vuelve: elige la tienda a mano para la tanda, la pistola lee solo el N.º de pedido y cada lectura queda aquí con su tipo, quién y cuándo. De las
-- asignaciones a Servientrega salen las guías Recaudo / Pagado / Cambios en el formato de carga de Servientrega. Alimenta la Reportería, pero aparte.

-- 1) Cada lectura de la pistola. Solo el servidor la toca (RLS sin políticas). Una lectura equivocada no se borra: se anula (anulado_en).
create table if not exists despacho_pistoleo (
  id uuid primary key default uuid_v7(),
  pais_id uuid not null references paises(id),
  tienda_id uuid not null references tiendas(id),
  tipo text not null check (tipo in (
    'asignacion_servientrega', 'asignacion_servientrega_cambio', 'devolucion_servientrega', 'devolucion_delivery', 'no_salio'
  )),
  -- Lo que leyó la pistola, ya limpio («#1234» → «1234»).
  numero text not null check (length(numero) between 1 and 30),
  -- El pedido del sistema, si se encontró en esa tienda (null = no está en Pedidos de tienda todavía).
  orden_id uuid references ven_ordenes(id) on delete set null,
  -- El día de Panamá de la lectura (el historial va por día; una misma lectura no se repite en el mismo día).
  dia date not null,
  leido_en timestamptz not null default now(),
  leido_por uuid,
  leido_por_nombre text,
  anulado_en timestamptz,
  anulado_por_nombre text
);
create unique index if not exists despacho_pistoleo_unica
  on despacho_pistoleo (tienda_id, tipo, numero, dia) where anulado_en is null;
create index if not exists despacho_pistoleo_dia on despacho_pistoleo (pais_id, dia desc, leido_en desc);
create index if not exists despacho_pistoleo_orden on despacho_pistoleo (orden_id) where orden_id is not null;
alter table despacho_pistoleo enable row level security;

-- 2) El módulo `despacho`: a los roles y personas que ya trabajan Envíos Delivery, con el mismo nivel.
insert into permisos_rol (rol_id, modulo, solo_lectura)
select rol_id, 'despacho', solo_lectura from permisos_rol where modulo = 'despacho-ciudad'
on conflict (rol_id, modulo) do nothing;

insert into permisos_persona (perfil_id, modulo, nivel)
select perfil_id, 'despacho', nivel from permisos_persona where modulo = 'despacho-ciudad'
on conflict (perfil_id, modulo) do nothing;

notify pgrst, 'reload schema';

-- Revisión: la tabla debe decir «sí» y debe haber roles con el módulo.
select
  case when exists (select 1 from information_schema.tables where table_name = 'despacho_pistoleo') then 'sí' else 'NO' end as tabla,
  (select count(*) from permisos_rol where modulo = 'despacho') as roles_con_el_modulo,
  (select count(*) from permisos_persona where modulo = 'despacho') as personas_con_el_modulo;
