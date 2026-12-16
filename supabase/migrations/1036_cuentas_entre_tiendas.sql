-- Cuentas entre tiendas de una misma empresa (16 dic 2026, pedido de María José). Cuando una tienda paga algo de otra de
-- la misma empresa, la segunda le queda debiendo. Cada renglón se anota con el sentido de la deuda: `deudor` le debe a
-- `acreedor`. Un cargo la sube; una compensación, una transferencia o un ajuste la bajan. Sin interés, en dólares.
-- La transferencia que salda crea dos movimientos en el libro (sale de una cuenta, entra en otra) que se concilian con el
-- banco como cualquier movimiento.

create table if not exists fin_tiendas_cuentas (
  id uuid primary key default gen_random_uuid(),
  entidad_id uuid references fin_entidades(id),
  acreedor_unidad_id uuid not null references fin_unidades(id),
  deudor_unidad_id uuid not null references fin_unidades(id),
  tipo text not null check (tipo in ('cargo', 'compensacion', 'transferencia', 'ajuste')),
  fecha date not null,
  monto numeric(14, 2) not null check (monto > 0),
  concepto text,
  -- El gasto del libro que pagó la otra tienda (cargo desde «Quién lo pagó»).
  movimiento_id uuid references fin_movimientos(id) on delete cascade,
  -- Los dos movimientos del libro de una transferencia.
  mov_sale_id uuid references fin_movimientos(id) on delete set null,
  mov_entra_id uuid references fin_movimientos(id) on delete set null,
  -- Los dos renglones de una compensación comparten grupo.
  grupo uuid,
  origen text not null default 'manual' check (origen in ('manual', 'libro', 'sistema')),
  origen_clave text unique,
  creado_por uuid,
  creado_por_nombre text,
  creado_en timestamptz not null default now(),
  check (acreedor_unidad_id <> deudor_unidad_id)
);
create index if not exists fin_tiendas_cuentas_par on fin_tiendas_cuentas (acreedor_unidad_id, deudor_unidad_id);
create index if not exists fin_tiendas_cuentas_mov on fin_tiendas_cuentas (movimiento_id) where movimiento_id is not null;
alter table fin_tiendas_cuentas enable row level security;

-- Los dos lados de una transferencia en el libro: fuera del EERR (es plata de la misma empresa).
insert into fin_tipos (nombre, seccion, signo, orden) values
  ('Transferencia entre tiendas enviada', 'patrimonial', -1, 9105),
  ('Transferencia entre tiendas recibida', 'patrimonial', 1, 9106)
on conflict (nombre) do nothing;

notify pgrst, 'reload schema';

-- Revisión: debe decir «quedó».
select case
  when exists (select 1 from information_schema.tables where table_name = 'fin_tiendas_cuentas')
   and (select count(*) from fin_tipos where nombre like 'Transferencia entre tiendas %') = 2
  then 'quedó: fin_tiendas_cuentas y los dos tipos de transferencia'
  else 'FALTA: revisar fin_tiendas_cuentas o los tipos'
end as resultado;
