-- 1244 · App de los deliverys: «Cómo pagar» y MiPOS por repartidor (28 dic 2026, pedido de María José).
-- Reversa: supabase/rollbacks/1244_rollback.sql. Se puede correr dos veces.
--
-- 1) despacho_deliverys.usa_mipos: a quién le sale MiPOS (punto de venta) al entregar. Hoy, July Calle, Yoselyn Viaña y Aníbal Pérez.
-- 2) despacho_como_pagar: lo que el repartidor le muestra al cliente para pagar (QR de Yappy y cuenta), una fila por grupo de tiendas. Lo edita
--    Administración en Envíos Delivery › Cuentas de repartidores. «yappy = false» también quita Yappy de las formas de pago de esas tiendas (Nuvo).
-- RLS activado y sin políticas: solo el servidor.
set local lock_timeout = '5s';

alter table despacho_deliverys add column if not exists usa_mipos boolean not null default false;

update despacho_deliverys d set usa_mipos = true
where exists (
  select 1 from unnest(d.couriers) c
  where translate(upper(btrim(regexp_replace(c, '\s+', ' ', 'g'))), 'ÁÉÍÓÚÑ', 'AEIOUN') in ('JULY CALLE', 'YOSELYN VIANA', 'ANIBAL PEREZ')
);

create table if not exists despacho_como_pagar (
  id uuid primary key default gen_random_uuid(),
  grupo text not null check (grupo in ('oferfy_kenku', 'nuvo', 'clicksi')),
  nombre text not null check (char_length(nombre) <= 60),
  yappy boolean not null default true,
  yappy_usuario text check (char_length(yappy_usuario) <= 60),
  qr_ruta text check (char_length(qr_ruta) <= 300),
  banco text check (char_length(banco) <= 60),
  tipo_cuenta text check (char_length(tipo_cuenta) <= 30),
  numero text check (char_length(numero) <= 40),
  titular text check (char_length(titular) <= 120),
  aviso text check (char_length(aviso) <= 200),
  actualizado_en timestamptz not null default now(),
  actualizado_por_nombre text
);
alter table despacho_como_pagar enable row level security;
select espacio_proteger('despacho_como_pagar');
alter table despacho_como_pagar drop constraint if exists despacho_como_pagar_espacio_grupo_key;
alter table despacho_como_pagar add constraint despacho_como_pagar_espacio_grupo_key unique (workspace_id, grupo);

-- Lo que pasó María José el 28 dic 2026 (la cuenta de ClickSi, cuando la pasen).
insert into despacho_como_pagar (grupo, nombre, yappy, yappy_usuario, qr_ruta, banco, tipo_cuenta, numero, titular)
values
  ('oferfy_kenku', 'Oferfy y Kenku', true, '@oceansecommerce', 'publico:/deliveries/qr-oceans.png', 'Banco General', 'ahorros', '04-03-97-403755-4', 'Oceans Ecommerce, S.A.'),
  ('nuvo', 'Nuvo', false, null, null, 'BAC', 'ahorros', '115763500', 'Oceans Ecommerce, S.A.'),
  ('clicksi', 'ClickSi', true, '@TiendasMRD', 'publico:/deliveries/qr-clicksi.png', null, null, null, null)
on conflict (workspace_id, grupo) do nothing;

notify pgrst, 'reload schema';

select case
  when to_regclass('despacho_como_pagar') is not null
   and (select count(*) from despacho_como_pagar) >= 3
   and exists (select 1 from information_schema.columns where table_name = 'despacho_deliverys' and column_name = 'usa_mipos')
  then 'quedó: Cómo pagar y MiPOS (' || (select count(*) from despacho_deliverys where usa_mipos) || ' repartidores con MiPOS)'
  else 'NO quedó: revisa el error de arriba'
end as resultado;
