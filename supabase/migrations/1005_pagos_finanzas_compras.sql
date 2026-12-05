-- 1005 · Compras › «Quién lo paga» y Pagos asignados a Finanzas (pedido de Hernán, 5 dic 2026).
-- Reversa: supabase/rollbacks/1005_rollback.sql. Se puede correr dos veces.
--
-- Francis resuelve los pagos a proveedores de varias formas (deudas de otros países, tarjeta, financiamiento…); solo algunos le tocan a María José.
-- 1. En cada compra, quién cubre el primer pago y quién el segundo (`pago1_quien`, `pago2_quien`). Vacío = sin asignar.
-- 2. Lo que María José ya pagó de lo que tenía asignado: un registro por compra y pago (1 o 2), con el día, el monto y quién lo marcó.
--    Es solo de Finanzas: no cambia la etapa ni «Pagado a Proveedor» de la compra.

alter table wms_compras add column if not exists pago1_quien text;
alter table wms_compras add column if not exists pago2_quien text;

do $$
begin
  alter table wms_compras add constraint wms_compras_pago1_quien_check
    check (pago1_quien is null or pago1_quien in ('finanzas', 'deuda_pais', 'tarjeta', 'financiamiento', 'otro'));
exception when duplicate_object then null;
end $$;

do $$
begin
  alter table wms_compras add constraint wms_compras_pago2_quien_check
    check (pago2_quien is null or pago2_quien in ('finanzas', 'deuda_pais', 'tarjeta', 'financiamiento', 'otro'));
exception when duplicate_object then null;
end $$;

create index if not exists wms_compras_pago1_finanzas on wms_compras (id) where pago1_quien = 'finanzas';
create index if not exists wms_compras_pago2_finanzas on wms_compras (id) where pago2_quien = 'finanzas';

create table if not exists compras_pagos_finanzas (
  id uuid primary key default gen_random_uuid(),
  compra_id uuid not null references wms_compras(id) on delete cascade,
  pago smallint not null check (pago in (1, 2)),
  monto numeric(14, 2) not null check (monto > 0),
  dia date not null,
  pagado_por uuid,
  pagado_por_nombre text,
  creado_en timestamptz not null default now(),
  unique (compra_id, pago)
);
alter table compras_pagos_finanzas enable row level security;
create index if not exists compras_pagos_finanzas_creado on compras_pagos_finanzas (creado_en desc);

notify pgrst, 'reload schema';

-- Revisión: las dos columnas y la tabla quedaron (debe decir 2 y true).
select
  (select count(*) from information_schema.columns where table_name = 'wms_compras' and column_name in ('pago1_quien', 'pago2_quien')) as columnas_quien_paga,
  (select to_regclass('public.compras_pagos_finanzas') is not null) as tabla_pagos_finanzas;
