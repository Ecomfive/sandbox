-- 1215 · «Dar de baja todo» queda en Defectuosos (24 dic 2026, pedido de Jhokser: todo lo que se dé de baja debe verse en la pestaña de Defectuosos).
--
-- La baja total de un producto y sus variantes (PR 1179) hacía un ajuste por variante en el libro de movimientos, pero no dejaba nada en el registro de Defectuosos.
-- Ahora cada variante y bodega queda anotada en `wms_diferencias` con el origen «baja_total» («Baja de stock»), junto a los dañados y faltantes, y el movimiento
-- y el registro se guardan juntos (`wms_baja_total`): o sale todo y queda anotado, o no pasa nada. No es una merma para Finanzas: Mermas y reclamos no lo trae.
-- Se puede correr dos veces. Reversa: supabase/rollbacks/1215_rollback.sql

alter table wms_diferencias drop constraint if exists wms_diferencias_origen_check;
alter table wms_diferencias add constraint wms_diferencias_origen_check
  check (origen in ('recepcion', 'despacho', 'devolucion', 'muestra', 'perdida', 'vencido', 'uso_interno', 'otro', 'reembolso_sin_retiro', 'baja_total'));
alter table wms_diferencias drop constraint if exists wms_diferencias_motivo_check;
alter table wms_diferencias add constraint wms_diferencias_motivo_check
  check (motivo in ('lote_parcial', 'faltante', 'danado', 'de_mas', 'cambiado', 'vencido', 'uso_interno', 'otro', 'sin_retiro', 'baja_total'));

-- Da de baja varias variantes (y lotes) a la vez y deja su registro. `p_operaciones` es una lista de {sku, bodega, lote, unidades, producto}: cada una resta esas
-- unidades del físico (un ajuste, con el mismo motivo) y, por producto y bodega, queda una línea en `wms_diferencias` con su número DIF, que el movimiento nombra.
create or replace function wms_baja_total(p_operaciones jsonb, p_motivo text, p_usuario uuid, p_nombre text) returns jsonb
language plpgsql as $$
declare
  g record;
  o record;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_bodega text;
  v_pais uuid;
  v_numero integer;
  v_numeros integer[] := '{}';
  v_movimientos integer := 0;
  v_unidades integer := 0;
begin
  if v_motivo = '' then
    raise exception 'Escribe por qué se da de baja.';
  end if;
  if p_operaciones is null or jsonb_typeof(p_operaciones) <> 'array' or jsonb_array_length(p_operaciones) = 0 then
    raise exception 'No hay nada que dar de baja.';
  end if;
  if jsonb_array_length(p_operaciones) > 500 then
    raise exception 'Son demasiados movimientos de una vez: elige menos bodegas.';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_operaciones) x
    where coalesce(x ->> 'sku', '') = '' or coalesce(x ->> 'bodega', '') = '' or coalesce((x ->> 'unidades')::integer, 0) <= 0
  ) then
    raise exception 'La baja trae una cantidad o un producto no válido.';
  end if;

  for g in
    select (x ->> 'sku')::uuid as sku, (x ->> 'bodega')::uuid as bodega, max(x ->> 'producto') as producto, sum((x ->> 'unidades')::integer)::integer as unidades
    from jsonb_array_elements(p_operaciones) x
    group by 1, 2
    order by 3, 2
  loop
    select nombre, pais_id into v_bodega, v_pais from wms_bodegas where id = g.bodega;
    if not found then
      raise exception 'La bodega no existe.';
    end if;
    insert into wms_diferencias (pais_id, origen, motivo, tienda, sku_maestro_id, producto, unidades, descripcion, bodega_id, creado_por, creado_por_nombre)
    values (v_pais, 'baja_total', 'baja_total', 'ECOMFIVE', g.sku, left(coalesce(g.producto, 'Producto'), 300), g.unidades, left('Bodega: ' || v_bodega || '. ' || v_motivo, 600), g.bodega, p_usuario, left(p_nombre, 120))
    returning numero into v_numero;
    v_numeros := v_numeros || v_numero;

    for o in
      select nullif(x ->> 'lote', '')::uuid as lote, (x ->> 'unidades')::integer as unidades
      from jsonb_array_elements(p_operaciones) x
      where (x ->> 'sku')::uuid = g.sku and (x ->> 'bodega')::uuid = g.bodega
    loop
      perform wms_registrar_movimiento(
        p_sku => g.sku, p_bodega => g.bodega, p_tipo => 'ajuste', p_cantidad => -o.unidades, p_origen => 'manual',
        p_referencia => 'Baja total · DIF-' || lpad(v_numero::text, greatest(4, length(v_numero::text)), '0'),
        p_motivo => v_motivo, p_usuario => p_usuario, p_lote => o.lote
      );
      v_movimientos := v_movimientos + 1;
      v_unidades := v_unidades + o.unidades;
    end loop;
  end loop;

  return jsonb_build_object('registros', coalesce(array_length(v_numeros, 1), 0), 'movimientos', v_movimientos, 'unidades', v_unidades, 'numeros', to_jsonb(v_numeros));
end;
$$;

notify pgrst, 'reload schema';

-- Revisión: debe decir «ok» en las tres.
select
  (select count(*) = 1 from pg_constraint where conname = 'wms_diferencias_origen_check' and pg_get_constraintdef(oid) like '%baja_total%') as origen_ok,
  (select count(*) = 1 from pg_constraint where conname = 'wms_diferencias_motivo_check' and pg_get_constraintdef(oid) like '%baja_total%') as motivo_ok,
  (select count(*) = 1 from pg_proc where proname = 'wms_baja_total') as funcion_ok;
