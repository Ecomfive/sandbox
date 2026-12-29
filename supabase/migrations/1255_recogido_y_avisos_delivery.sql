-- 1255 · App de los deliverys (29 dic 2026, pedido de María José, punto 9, pantallas App 6 y App 7). Reversa: supabase/rollbacks/1255_rollback.sql.
-- Se puede correr dos veces.
--
-- 1) Foto al recoger (App 6): en un cambio o retiro, el delivery dice si el cliente le entregó el producto anterior. `recogido` = 'si' (con la foto
--    `recogido_foto`, que lo protege: muestra cómo lo recibió) o 'no' (con `recogido_motivo`: atención al cliente lo contacta). Columnas en mon_despachos.
-- 2) Avisos con «Entendido» (App 7): cuando atención al cliente cambia la dirección, anula, reprograma o se confirma el pago por adelantado de un pedido
--    que ya va en la calle, le sale un aviso al delivery. `visto_en` = cuándo tocó «Entendido». Tabla nueva `despacho_avisos`, protegida por espacio.
--    RLS activado y sin políticas: solo el servidor.
set local lock_timeout = '5s';

alter table mon_despachos add column if not exists recogido text;
alter table mon_despachos add column if not exists recogido_motivo text;
alter table mon_despachos add column if not exists recogido_foto text;
alter table mon_despachos add column if not exists recogido_en timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'mon_despachos_recogido_check') then
    alter table mon_despachos add constraint mon_despachos_recogido_check check (recogido is null or recogido in ('si', 'no'));
  end if;
end $$;

create table if not exists despacho_avisos (
  id uuid primary key default gen_random_uuid(),
  item_id text not null,
  courier text,
  orden_id uuid,
  numero text check (char_length(numero) <= 60),
  tienda text check (char_length(tienda) <= 60),
  tipo text not null check (tipo in ('direccion', 'anulado', 'pagado', 'reprogramado')),
  detalle text check (char_length(detalle) <= 400),
  creado_en timestamptz not null default now(),
  creado_por_nombre text check (char_length(creado_por_nombre) <= 120),
  visto_en timestamptz
);
alter table despacho_avisos enable row level security;
select espacio_proteger('despacho_avisos');
create index if not exists despacho_avisos_courier_idx on despacho_avisos (courier, creado_en desc) where visto_en is null;
create index if not exists despacho_avisos_item_idx on despacho_avisos (item_id);

notify pgrst, 'reload schema';

select 'quedó: foto al recoger y avisos al delivery' as resultado,
  (select count(*) from information_schema.columns where table_name = 'mon_despachos' and column_name in ('recogido', 'recogido_motivo', 'recogido_foto', 'recogido_en')) as columnas_nuevas_4,
  (select count(*) from pg_constraint where conname = 'mon_despachos_recogido_check') as regla_1,
  (case when to_regclass('despacho_avisos') is not null then 1 else 0 end) as tabla_avisos_1,
  (select count(*) from information_schema.columns where table_name = 'despacho_avisos' and column_name = 'workspace_id') as protegida_por_espacio_1;
