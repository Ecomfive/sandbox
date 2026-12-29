-- Envíos Delivery › Fichas B a E (29 dic 2026, pedido de María José):
-- C «Falta un paquete»: el delivery marcó que lo devuelve y no lo trajo. `falta_paquete` = 'lo_trae' (lo trae después) o 'perdido' (se le descuenta el
--   costo del producto en su pago semanal: `falta_costo`).
-- D/E «Recibir el producto de un cambio o retiro»: cómo llegó lo que trajo el delivery. `retiro_recibido` = 'bueno', 'danado' o 'no_vino'; `retiro_motivo`
--   (qué tiene, o por qué no lo trajo), `retiro_fotos` y `retiro_costo` (lo que se le descuenta si se perdió con él).
-- (B, cambiar el estado a mano con motivo, no necesita columnas: queda en la actividad de la fila.)
-- Sin tablas nuevas: solo columnas en `mon_despachos` (ya protegida por espacio). La lectura de Monday no toca estas columnas.
-- Se puede correr más de una vez.
-- Reversa: supabase/rollbacks/1253_rollback.sql

alter table mon_despachos add column if not exists falta_paquete text;
alter table mon_despachos add column if not exists falta_costo numeric(12, 2);
alter table mon_despachos add column if not exists falta_en timestamptz;
alter table mon_despachos add column if not exists retiro_recibido text;
alter table mon_despachos add column if not exists retiro_motivo text;
alter table mon_despachos add column if not exists retiro_fotos text[];
alter table mon_despachos add column if not exists retiro_costo numeric(12, 2);
alter table mon_despachos add column if not exists retiro_en timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'mon_despachos_falta_paquete_check') then
    alter table mon_despachos add constraint mon_despachos_falta_paquete_check check (falta_paquete is null or falta_paquete in ('lo_trae', 'perdido'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'mon_despachos_retiro_recibido_check') then
    alter table mon_despachos add constraint mon_despachos_retiro_recibido_check check (retiro_recibido is null or retiro_recibido in ('bueno', 'danado', 'no_vino'));
  end if;
end $$;

notify pgrst, 'reload schema';

select 'quedó: fichas B a E de Envíos Delivery' as resultado,
  (select count(*) from information_schema.columns where table_name = 'mon_despachos'
     and column_name in ('falta_paquete', 'falta_costo', 'falta_en', 'retiro_recibido', 'retiro_motivo', 'retiro_fotos', 'retiro_costo', 'retiro_en')) as columnas_nuevas_8,
  (select count(*) from pg_constraint where conname in ('mon_despachos_falta_paquete_check', 'mon_despachos_retiro_recibido_check')) as reglas_2;
