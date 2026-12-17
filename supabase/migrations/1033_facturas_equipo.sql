-- 1033 · Facturas del equipo (16 dic 2026, pedido de María José; Hernán lo prueba primero con sus correos).
-- Cada persona conecta su Gmail de @ecomfive.io («Conectar mi correo», OAuth de Google, solo lectura). El sistema busca en ese
-- buzón los correos de facturas y recibos de las apps que pagamos, la IA lee cada uno (y su PDF) y deja la factura en la
-- bandeja de María José, que la verifica: al verificarla entra sola al Libro de movimientos con su PDF de comprobante. Con las
-- facturas de cada servicio el sistema arma las suscripciones y saca su día de cobro.
--
-- 1. `fac_gmail`: una fila por persona con su correo conectado y los tokens de Google **cifrados** (AES-256-GCM con la clave de
--    servidor `FACTURAS_TOKEN_KEY`; nunca en texto plano ni en el navegador), hasta dónde se leyó y el último error.
-- 2. `fac_correos_vistos`: los correos ya mirados (solo el id de Gmail), para no leerlos ni pagarlos dos veces. Del correo que
--    no es factura no se guarda nada más.
-- 3. `fac_suscripciones`: un servicio pagado en una cuenta de correo (Claude en el correo de Hernán, Shopify en el de Alex…):
--    monto habitual, cada cuánto cobra, día de cobro y próximo cobro (calculados con sus facturas), y la tienda, el tipo y la
--    forma de pago con que se registra en el libro (quedan de la primera verificación). Con `registrar_solo` las próximas
--    facturas de ese servicio entran solas al libro.
-- 4. `fac_facturas`: cada factura encontrada (o subida), lo que leyó la IA, su PDF en `fin-comprobantes/facturas-equipo/…`, y
--    su estado: por revisar → en el libro (con el movimiento creado), devuelta o descartada.
-- 5. Permisos: el módulo `facturas-equipo` (conectar el correo y ver lo propio) y `revisar-facturas` (la bandeja, verificar y
--    las suscripciones de todos), por persona. Para la prueba: Hernán y María José los dos.
--
-- RLS activado y sin políticas (SEGURIDAD.md): solo el servidor, con la clave de servicio. Se puede correr dos veces.
-- Reversa: supabase/rollbacks/1033_rollback.sql

create table if not exists fac_gmail (
  usuario_id uuid primary key references auth.users(id) on delete cascade,
  correo text not null check (length(correo) between 3 and 200),
  access_token_cifrado text not null,
  refresh_token_cifrado text not null,
  access_expira timestamptz not null,
  conectado_en timestamptz not null default now(),
  -- Desde qué fecha se buscan correos (la primera lectura va 12 meses atrás).
  leer_desde date not null,
  ultima_lectura timestamptz,
  ultimo_error text check (ultimo_error is null or length(ultimo_error) <= 1000),
  actualizado_en timestamptz not null default now()
);
alter table fac_gmail enable row level security;
comment on table fac_gmail is 'Facturas del equipo: el Gmail conectado de cada persona y sus tokens OAuth cifrados (AES-GCM, FACTURAS_TOKEN_KEY).';

create table if not exists fac_correos_vistos (
  usuario_id uuid not null references auth.users(id) on delete cascade,
  gmail_id text not null check (length(gmail_id) between 1 and 100),
  visto_en timestamptz not null default now(),
  primary key (usuario_id, gmail_id)
);
alter table fac_correos_vistos enable row level security;

create table if not exists fac_suscripciones (
  id uuid primary key default gen_random_uuid(),
  -- El servicio normalizado («claude», «shopify», «google-workspace»): con el correo, identifica la suscripción.
  clave text not null check (clave ~ '^[a-z0-9-]{1,60}$'),
  servicio text not null check (length(servicio) between 1 and 120),
  proveedor text check (proveedor is null or length(proveedor) <= 120),
  correo_cuenta text not null check (length(correo_cuenta) between 3 and 200),
  responsable_id uuid references auth.users(id) on delete set null,
  responsable_nombre text,
  tarjeta4 text check (tarjeta4 is null or tarjeta4 ~ '^[0-9]{4}$'),
  moneda text not null default 'USD' check (moneda ~ '^[A-Z]{3}$'),
  monto_habitual numeric(14, 2),
  periodicidad text check (periodicidad is null or periodicidad in ('mensual', 'anual', 'semanal', 'irregular')),
  dia_cobro smallint check (dia_cobro is null or dia_cobro between 1 and 31),
  ultimo_cobro date,
  proximo_cobro date,
  -- Cómo entra al libro (de la primera verificación; María José lo puede cambiar).
  unidad_id uuid references fin_unidades(id) on delete set null,
  tipo_id uuid references fin_tipos(id) on delete set null,
  cuenta_id uuid references fin_cuentas(id) on delete set null,
  en_eerr boolean not null default true,
  en_flujo boolean not null default true,
  registrar_solo boolean not null default false,
  -- Quién lo encendió: las que entran solas quedan a su nombre.
  registrar_solo_por uuid references auth.users(id) on delete set null,
  activa boolean not null default true,
  notas text check (notas is null or length(notas) <= 500),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  unique (clave, correo_cuenta)
);
alter table fac_suscripciones enable row level security;

create table if not exists fac_facturas (
  id uuid primary key default gen_random_uuid(),
  -- De quién es el buzón (o quién la subió).
  usuario_id uuid not null references auth.users(id) on delete cascade,
  usuario_nombre text,
  origen text not null default 'gmail' check (origen in ('gmail', 'subida')),
  gmail_id text check (gmail_id is null or length(gmail_id) <= 100),
  correo_cuenta text,
  remitente text check (remitente is null or length(remitente) <= 300),
  asunto text check (asunto is null or length(asunto) <= 300),
  recibido_en timestamptz,
  servicio text,
  clave_servicio text check (clave_servicio is null or clave_servicio ~ '^[a-z0-9-]{1,60}$'),
  proveedor text,
  fecha date,
  total numeric(14, 2),
  moneda text not null default 'USD' check (moneda ~ '^[A-Z]{3}$'),
  itbms numeric(14, 2),
  numero text check (numero is null or length(numero) <= 80),
  concepto text check (concepto is null or length(concepto) <= 200),
  periodicidad text check (periodicidad is null or periodicidad in ('mensual', 'anual', 'semanal', 'unica')),
  tarjeta4 text check (tarjeta4 is null or tarjeta4 ~ '^[0-9]{4}$'),
  archivo_ruta text check (archivo_ruta is null or archivo_ruta ~ '^facturas-equipo/[A-Za-z0-9._/-]{1,250}$'),
  archivo_nombre text,
  estado text not null default 'por_revisar' check (estado in ('por_revisar', 'en_libro', 'devuelta', 'descartada')),
  suscripcion_id uuid references fac_suscripciones(id) on delete set null,
  movimiento_id uuid references fin_movimientos(id) on delete set null,
  -- Entró sola al libro (suscripción con `registrar_solo`).
  automatica boolean not null default false,
  revisado_por uuid references auth.users(id) on delete set null,
  revisado_por_nombre text,
  revisado_en timestamptz,
  nota text check (nota is null or length(nota) <= 500),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
create unique index if not exists fac_facturas_gmail on fac_facturas (usuario_id, gmail_id) where gmail_id is not null;
create index if not exists fac_facturas_estado on fac_facturas (estado, fecha desc);
create index if not exists fac_facturas_suscripcion on fac_facturas (suscripcion_id, fecha);
alter table fac_facturas enable row level security;

-- Los permisos, por persona (Usuarios y roles › Permisos propios). Para la prueba, Hernán y María José.
insert into permisos_persona (perfil_id, modulo, nivel)
select p.id, m.modulo, 'edicion'
from perfiles p
cross join (values ('facturas-equipo'), ('revisar-facturas')) as m(modulo)
where p.activo and (p.nombre ilike 'Hernán Betancourt%' or p.nombre ilike 'María José Aponte%')
on conflict (perfil_id, modulo) do nothing;

notify pgrst, 'reload schema';

-- Revisión: debe decir «quedó» y «permisos: 4».
select
  case when (select count(*) from information_schema.tables where table_schema = 'public'
               and table_name in ('fac_gmail', 'fac_correos_vistos', 'fac_suscripciones', 'fac_facturas')) = 4
       then 'quedó' else 'NO quedó' end as resultado,
  (select count(*) from permisos_persona where modulo in ('facturas-equipo', 'revisar-facturas')) as permisos;
