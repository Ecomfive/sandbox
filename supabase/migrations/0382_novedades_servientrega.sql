-- Novedades de Servientrega (1 dic 2026, pedido de Beatriz y Jorge): cuando SISCORE dice que la guía de un pedido tiene una novedad («teléfono incorrecto
-- o apagado», «no hay quien reciba», «reprogramación a solicitud del cliente»…), el sistema avisa a quien esté marcado en Configuración › «Avisos»
-- («Novedad de Servientrega»), el pedido sale en rojo y en la vista «Novedad Servientrega» de Pedidos de tienda hasta que una asesora la gestiona.
--   * `novedad_avisada`: la novedad (día del estado | estado) que ya se avisó, para no avisar dos veces la misma.
--   * `novedad_gestionada`, `_por`, `_en`: la novedad que la asesora ya gestionó («Ya la gestioné» en la ficha). Si Servientrega pone otra, vuelve a salir.
-- Reversa: supabase/rollbacks/0382_rollback.sql. Se puede correr dos veces.

alter table tienda_guias add column if not exists novedad_avisada text;
alter table tienda_guias add column if not exists novedad_gestionada text;
alter table tienda_guias add column if not exists novedad_gestionada_por uuid references perfiles(id) on delete set null;
alter table tienda_guias add column if not exists novedad_gestionada_en timestamptz;

comment on column tienda_guias.novedad_avisada is 'La novedad de Servientrega (día del estado | estado) que ya se avisó a las asesoras.';
comment on column tienda_guias.novedad_gestionada is 'La novedad de Servientrega (día del estado | estado) que una asesora marcó como gestionada.';

-- Las guías con novedad, rápido de encontrar (la carga programada las mira cada 30 minutos).
create index if not exists tienda_guias_con_novedad on tienda_guias (tienda_id) where estado_grupo = 'novedad';

-- A quién se avisa: el mismo registro de los avisos de Compras y del pago por adelantado (sin nadie de entrada).
alter table compras_avisos_destinatarios drop constraint if exists compras_avisos_destinatarios_evento_check;
alter table compras_avisos_destinatarios add constraint compras_avisos_destinatarios_evento_check
  check (evento in ('llegada_puerto', 'llegada_bodega', 'pago_adelantado', 'novedad_servientrega'));

-- El tipo «novedad» en los avisos personales. Se conserva todo lo que ya aceptaba la regla (como en la 0331) y se suma el nuevo.
do $$
declare
  r record;
  m text[];
  v text;
  valores text[] := array['mencion', 'proveedor', 'tarea', 'sin_stock', 'whatsapp', 'remision', 'cierre', 'llegada', 'adelanto', 'seguridad', 'novedad'];
begin
  for r in
    select c.conname, pg_get_constraintdef(c.oid) as def from pg_constraint c
    where c.conrelid = 'public.notificaciones_usuario'::regclass and c.contype = 'c' and pg_get_constraintdef(c.oid) ilike '%tipo%'
  loop
    for m in select regexp_matches(r.def, '''([^'']+)''', 'g') loop
      foreach v in array (case when left(m[1], 1) = '{' then string_to_array(btrim(m[1], '{}'), ',') else array[m[1]] end) loop
        v := btrim(v, ' "');
        if v <> '' and not (v = any (valores)) then
          valores := valores || v;
        end if;
      end loop;
    end loop;
    execute format('alter table public.notificaciones_usuario drop constraint %I', r.conname);
  end loop;
  execute format('alter table public.notificaciones_usuario add constraint notificaciones_usuario_tipo_check check (tipo = any (%L::text[])) not valid', valores);
end $$;

notify pgrst, 'reload schema';

-- Revisión (solo lee): lo esperado es «columnas = 4», «evento_permitido = true», «tipo_permitido = true» y, en «guias_con_novedad», cuántas hay hoy.
select
  (select count(*) from information_schema.columns where table_name = 'tienda_guias' and column_name like 'novedad_%') as columnas,
  (select pg_get_constraintdef(oid) ilike '%novedad_servientrega%' from pg_constraint where conname = 'compras_avisos_destinatarios_evento_check') as evento_permitido,
  (select pg_get_constraintdef(oid) ilike '%novedad%' from pg_constraint where conname = 'notificaciones_usuario_tipo_check') as tipo_permitido,
  (select count(*) from tienda_guias where estado_grupo = 'novedad' and orden_id is not null) as guias_con_novedad;
