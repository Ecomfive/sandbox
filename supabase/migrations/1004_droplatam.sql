-- Droplatam en el sistema (4 dic 2026, pedido de Hernán: «así mismo con Dropi Panamá o Drop Costa Rica, vamos a integrar Droplatam para México»). Droplatam
-- (mx.droplatam.com.br) es una marca blanca de Dropi México: la misma API (api.dropi.mx) y el mismo catálogo, pero otra cuenta de proveedor («ECOMFIVE», usuario
-- 20538 de Dropi México) distinta de la de app.dropi.mx («MARIA»). Es una plataforma aparte, como Drop y Dunamixfy en Costa Rica, y solo se lee: la extensión
-- «Ecomfive · Dropi» corre los mismos lectores de Dropi en la pestaña de Droplatam (lectores `droplatam_mx` y `droplatam_ventas_mx`) y el sistema guarda
-- (src/lib/droplatam/guardar.ts):
-- * Pedidos, cartera y retiros: en `ordenes`, `historial_cartera`, `retiros`/`dropi_retiros_sin_vincular` y `saldos_wallet` con la plataforma «Droplatam»
--   (esas tablas ya separan por país y plataforma), con su cuenta de extracción.
-- * droplatam_publicaciones: una fila por producto de la cuenta: precio al dropshipper, sugerido, stock (el privatizado aparte), sus privatizaciones (a qué
--   dropshipper y cuántas) con las ventas de 30 días de cada uno, y el producto de Producto (lo vincula una persona; la lectura solo sugiere). Lo que deja de
--   aparecer no se borra: queda con `en_droplatam = false`.
-- * plataforma_ventas_diarias con plataforma «droplatam»: lo vendido por producto y día (del historial de existencias, como Dropi).
-- * droplatam_vendedores: los dropshippers que venden nuestros productos allá.
-- La competencia no hace falta: el catálogo de Dropi México que ya se lee trae también los productos de Droplatam. El módulo «publicaciones-droplatam» toma los
-- permisos de Gestión de IDs Dropi. Solo el servidor lee y escribe (RLS sin políticas). Se puede correr de nuevo.
-- Reversa: supabase/rollbacks/1004_rollback.sql

insert into plataformas (nombre, tipo_operacion)
select 'Droplatam', 'proveeduria'
where not exists (select 1 from plataformas where nombre = 'Droplatam');

insert into pais_plataformas (pais_id, plataforma_id, tiene_datos, disponible_para_retiro, fulfillment_moneda)
select p.id, pl.id, true, false, 'MXN'
from paises p, plataformas pl
where p.codigo = 'MX' and pl.nombre = 'Droplatam'
on conflict (pais_id, plataforma_id) do nothing;

insert into cuentas_extraccion (plataforma_id, pais_id, tipo, etiqueta)
select pl.id, pa.id, 'proveedor', 'Droplatam proveedor MX'
from plataformas pl, paises pa
where pl.nombre = 'Droplatam' and pa.codigo = 'MX'
  and not exists (select 1 from cuentas_extraccion c where c.plataforma_id = pl.id and c.pais_id = pa.id and c.tipo = 'proveedor');

-- Su bodega externa en Inventario (como Dropi, Effi, Boxfull y Dunamixfy): ahí sale su stock y su cuadro de diferencias.
insert into wms_bodegas (pais_id, nombre, codigo, tipo, orden)
select pa.id, 'Droplatam', 'droplatam', 'externa', coalesce((select max(orden) from wms_bodegas b where b.pais_id = pa.id), 0) + 1
from paises pa
where pa.codigo = 'MX'
  and not exists (select 1 from wms_bodegas b where b.pais_id = pa.id and b.codigo = 'droplatam');

insert into permisos_rol (rol_id, modulo, solo_lectura)
select rol_id, 'publicaciones-droplatam', solo_lectura from permisos_rol where modulo = 'publicaciones-dropi'
on conflict (rol_id, modulo) do nothing;

create table if not exists droplatam_publicaciones (
  id uuid primary key default uuid_v7(),
  pais_id uuid not null references paises(id),
  -- El id del producto en Dropi México (el que muestra Droplatam en Productos).
  dropi_id text not null check (dropi_id ~ '^[0-9]{1,12}$'),
  nombre text not null,
  -- SIMPLE o VARIABLE.
  tipo text,
  categoria text,
  -- En pesos mexicanos: lo que paga el dropshipper y el precio de venta sugerido.
  precio numeric(14, 2) check (precio is null or precio >= 0),
  precio_sugerido numeric(14, 2) check (precio_sugerido is null or precio_sugerido >= 0),
  -- Las unidades de la cuenta en Droplatam (todas las bodegas) y, de ellas, las reservadas a dropshippers (privatizadas).
  stock integer check (stock is null or stock >= 0),
  stock_privado integer check (stock_privado is null or stock_privado >= 0),
  bodegas jsonb,
  -- Las privatizaciones: [{ usuario, nombre, correo, stock }] y, de cada una, lo vendido en 30 días: [{ usuario, nombre, netas30 }].
  privatizaciones jsonb,
  ventas_dropshippers jsonb,
  privado boolean not null default false,
  archivado boolean not null default false,
  foto_url text,
  foto_huella text,
  creado_en_dropi timestamptz,
  en_droplatam boolean not null default true,
  sku_maestro_id uuid references skus_maestros(id) on delete set null,
  sugerido_sku_id uuid references skus_maestros(id) on delete set null,
  sugerencia text check (sugerencia is null or sugerencia in ('seguro', 'sugerido', 'varios', 'falta_compuesto', 'ninguno')),
  primera_vez timestamptz not null default now(),
  ultima_vez timestamptz not null default now(),
  ventas_en timestamptz,
  actualizado_en timestamptz not null default now(),
  unique (pais_id, dropi_id)
);
create index if not exists droplatam_publicaciones_pais_idx on droplatam_publicaciones (pais_id, en_droplatam);
create index if not exists droplatam_publicaciones_sku_idx on droplatam_publicaciones (sku_maestro_id) where sku_maestro_id is not null;
alter table droplatam_publicaciones enable row level security;

create table if not exists droplatam_vendedores (
  pais_id uuid not null references paises(id),
  -- El id del usuario dropshipper en Dropi México y su nombre.
  dropi_usuario_id bigint not null,
  nombre text not null,
  pedidas integer not null default 0,
  ordenes integer not null default 0,
  no_efectivas integer not null default 0,
  netas_30d integer not null default 0,
  productos integer not null default 0,
  ultima_venta date,
  actualizado_en timestamptz not null default now(),
  primary key (pais_id, dropi_usuario_id)
);
alter table droplatam_vendedores enable row level security;

-- Las ventas diarias aceptan también Droplatam (el id es el de Dropi México, `droplatam_publicaciones.dropi_id`).
alter table plataforma_ventas_diarias drop constraint if exists plataforma_ventas_diarias_plataforma_check;
alter table plataforma_ventas_diarias add constraint plataforma_ventas_diarias_plataforma_check check (plataforma in ('effi', 'drop', 'dunamixfy', 'droplatam'));

notify pgrst, 'reload schema';

select case
  when exists (select 1 from plataformas where nombre = 'Droplatam')
   and exists (select 1 from cuentas_extraccion c join plataformas pl on pl.id = c.plataforma_id where pl.nombre = 'Droplatam')
   and to_regclass('public.droplatam_publicaciones') is not null
   and to_regclass('public.droplatam_vendedores') is not null
   and exists (select 1 from wms_bodegas b join paises pa on pa.id = b.pais_id where pa.codigo = 'MX' and b.codigo = 'droplatam')
  then 'quedó: Droplatam está como plataforma de México, con su cuenta, su bodega, sus productos y sus dropshippers'
  else 'NO quedó: falta algo de Droplatam (plataforma, cuenta, bodega o tablas)'
end as resultado;
