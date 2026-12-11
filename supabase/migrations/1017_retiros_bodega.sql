-- 1017 · Comunicación despacho › Retiros de bodega (11 dic 2026, pedido de Jhokser).
-- Reversa: supabase/rollbacks/1017_rollback.sql. Se puede correr dos veces.
--
-- Quien pide los retiros sube la orden (PDF o imagen: la que da el Depósito externo o la propia) y despacho la ve y la descarga, sin mandarla por WhatsApp.
-- No mueve inventario. RLS activado y sin políticas: solo el servidor. Los archivos van al almacén privado «despacho-retiros».

create table if not exists despacho_retiros_bodega (
  id uuid primary key default gen_random_uuid(),
  numero integer generated always as identity unique,
  tipo text not null check (tipo in ('deposito_externo', 'propio')),
  titulo text check (titulo is null or char_length(titulo) <= 120),
  nota text check (nota is null or char_length(nota) <= 500),
  fecha date,
  archivo_ruta text not null check (char_length(archivo_ruta) <= 300),
  archivo_nombre text not null check (char_length(archivo_nombre) <= 200),
  archivo_tipo text not null check (archivo_tipo in ('pdf', 'imagen')),
  creado_por uuid references perfiles(id) on delete set null,
  creado_por_nombre text,
  creado_en timestamptz not null default now(),
  quitado_en timestamptz,
  quitado_por_nombre text
);
create index if not exists despacho_retiros_bodega_creado on despacho_retiros_bodega (creado_en desc);
alter table despacho_retiros_bodega enable row level security;

insert into storage.buckets (id, name, public, file_size_limit)
values ('despacho-retiros', 'despacho-retiros', false, 15728640)
on conflict (id) do nothing;

notify pgrst, 'reload schema';

select case
  when to_regclass('despacho_retiros_bodega') is not null and exists (select 1 from storage.buckets where id = 'despacho-retiros')
  then 'quedó: Retiros de bodega'
  else 'NO quedó: revisa el error de arriba'
end as resultado;
