-- Pérdidas de inventario: que todas lleguen a Finanzas (22 dic 2026, pedido de María José; caso: Depósito Externo recibió 240 y entregó 238).
--   1. Más orígenes en el registro (`wms_diferencias`): faltante o pérdida en bodega, vencido, fotos o uso interno, y otro.
--   2. «Retenido»: unidades que siguen en la bodega pero no se venden mientras se reclaman (la cubeta `wms_stock.retenido` ya existía).
--   3. Un faltante descuenta del físico: el movimiento y el registro se guardan juntos (`wms_registrar_perdida`).
--   4. La baja desde la ficha del producto también deja su registro.
--   5. `wms_stock.danado_registrado`: cuántas de las dañadas ya tienen su registro en Finanzas, para no enviarlas dos veces.
-- Se puede correr de nuevo sin efecto. Reversa: supabase/rollbacks/1072_rollback.sql

-- 1 -------------------------------------------------------------------------------------------
alter table wms_diferencias drop constraint if exists wms_diferencias_origen_check;
alter table wms_diferencias add constraint wms_diferencias_origen_check
  check (origen in ('recepcion', 'despacho', 'devolucion', 'muestra', 'perdida', 'vencido', 'uso_interno', 'otro'));
alter table wms_diferencias drop constraint if exists wms_diferencias_motivo_check;
alter table wms_diferencias add constraint wms_diferencias_motivo_check
  check (motivo in ('lote_parcial', 'faltante', 'danado', 'de_mas', 'cambiado', 'vencido', 'uso_interno', 'otro'));

-- Quién la asume, cuando la persona lo eligió (si es null, lo decide la regla por origen y tienda). Clicksi nunca: a Clicksi se le cobra.
alter table wms_diferencias add column if not exists asume text;
alter table wms_diferencias drop constraint if exists wms_diferencias_asume_check;
alter table wms_diferencias add constraint wms_diferencias_asume_check check (asume is null or asume in ('ECOMFIVE', 'Oferfy', 'Nuvo', 'Kenku'));

-- 5 -------------------------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'wms_stock' and column_name = 'danado_registrado') then
    alter table wms_diferencias add column if not exists en_danado integer not null default 0;
    alter table wms_stock add column danado_registrado integer not null default 0;

    -- Lo ya registrado que sí pasó a dañado: su movimiento se guardó a la vez, con las mismas unidades, producto y bodega.
    update wms_diferencias d set en_danado = d.unidades
    where d.motivo = 'danado' and d.anulado_en is null and d.bodega_id is not null
      and exists (
        select 1 from wms_movimientos m
        where m.sku_maestro_id = d.sku_maestro_id and m.bodega_id = d.bodega_id
          and (m.cambios ->> 'danado')::integer = d.unidades
          and m.creado_en between d.creado_en - interval '2 minutes' and d.creado_en + interval '2 minutes'
      );
    update wms_stock s set danado_registrado = least(greatest(s.danado, 0), x.n)
    from (select sku_maestro_id, bodega_id, sum(en_danado)::integer as n from wms_diferencias where en_danado > 0 group by 1, 2) x
    where x.sku_maestro_id = s.sku_maestro_id and x.bodega_id = s.bodega_id;
  end if;
end $$;

-- Lo que comparten las funciones de abajo: la bodega es propia y el producto guarda stock sin lotes.
create or replace function wms_exigir_stock_simple(p_sku uuid, p_bodega uuid) returns void
language plpgsql as $$
declare
  v_bodega text;
  v_maneja boolean;
  v_tipo text;
begin
  select tipo into v_bodega from wms_bodegas where id = p_bodega;
  if not found then
    raise exception 'La bodega no existe.';
  end if;
  if v_bodega <> 'propia' then
    raise exception 'Esta bodega es externa: su stock solo lo cambia la sincronización.';
  end if;
  select maneja_vencimiento, tipo into v_maneja, v_tipo from skus_maestros where id = p_sku;
  if not found then
    raise exception 'El SKU maestro no existe.';
  end if;
  if v_tipo = 'combo' then
    raise exception 'Un producto compuesto no guarda stock.';
  end if;
  if v_maneja then
    raise exception 'Este producto maneja vencimiento: usa una salida o un ajuste por lote.';
  end if;
end;
$$;

-- 3, 4 y 5 --------------------------------------------------------------------------------------
-- Guarda una pérdida: mueve las unidades y deja su registro en `wms_diferencias`, todo o nada.
--   p_desde: 'disponible', 'retenido', 'danado' o 'nada' (solo el registro).
--   p_hacia: 'danado' (siguen en la bodega, sin venderse), 'fuera' (ya no existen: bajan el físico) o 'igual' (no se mueven).
--   danado → igual: unidades dañadas de antes que se envían a Finanzas. p_unidades null = todas las que falten por enviar.
--   danado → fuera: una baja. Las que ya tenían registro no se registran otra vez.
-- Devuelve {numero, id, registradas, unidades}: `numero` null si no hizo falta un registro nuevo.
create or replace function wms_registrar_perdida(
  p_sku uuid,
  p_bodega uuid,
  p_unidades integer,
  p_desde text,
  p_hacia text,
  p_nota text,
  p_usuario uuid,
  p_registro jsonb
) returns jsonb
language plpgsql as $$
declare
  s wms_stock%rowtype;
  f record;
  v_quedan integer;
  v_n integer := p_unidades;
  v_nuevas integer;
  v_ya integer;
  v_cambios jsonb;
  v_referencia text;
  v_id uuid;
  v_numero integer;
begin
  if (p_desde, p_hacia) not in (('nada', 'igual'), ('disponible', 'danado'), ('disponible', 'fuera'), ('retenido', 'danado'), ('retenido', 'fuera'), ('danado', 'fuera'), ('danado', 'igual')) then
    raise exception 'Movimiento no válido: de % a %.', p_desde, p_hacia;
  end if;
  if coalesce(btrim(p_nota), '') = '' then
    raise exception 'Escribe la nota.';
  end if;
  if v_n is null and not (p_desde = 'danado' and p_hacia = 'igual') then
    raise exception 'Escribe cuántas unidades son.';
  end if;
  if v_n is not null and v_n <= 0 then
    raise exception 'La cantidad debe ser mayor que cero.';
  end if;

  if p_desde <> 'nada' then
    perform wms_exigir_stock_simple(p_sku, p_bodega);
    select * into s from wms_stock where sku_maestro_id = p_sku and bodega_id = p_bodega for update;
    if not found then
      raise exception 'No hay unidades de ese producto en esa bodega.';
    end if;
  end if;
  v_nuevas := v_n;

  if p_desde = 'disponible' then
    if v_n > greatest(s.disponible, 0) then
      raise exception 'Solo hay % unidades disponibles en esa bodega.', greatest(s.disponible, 0);
    end if;
    v_cambios := case p_hacia when 'danado' then jsonb_build_object('danado', v_n) else jsonb_build_object('fisico', -v_n) end;
    v_referencia := case p_hacia when 'danado' then 'Defectuoso' else 'Merma' end;
  elsif p_desde = 'retenido' then
    if v_n > greatest(s.retenido, 0) then
      raise exception 'Solo hay % unidades retenidas en esa bodega.', greatest(s.retenido, 0);
    end if;
    v_cambios := case p_hacia when 'danado' then jsonb_build_object('retenido', -v_n, 'danado', v_n) else jsonb_build_object('fisico', -v_n, 'retenido', -v_n) end;
    v_referencia := 'Retenido: pasa a merma';
  elsif p_desde = 'danado' then
    v_ya := least(greatest(s.danado_registrado, 0), greatest(s.danado, 0));
    if p_hacia = 'igual' then
      v_n := coalesce(v_n, greatest(s.danado, 0) - v_ya);
      if v_n <= 0 then
        raise exception 'Esas unidades ya se enviaron a Finanzas.';
      end if;
      if v_n > greatest(s.danado, 0) - v_ya then
        raise exception 'Solo faltan % unidades por enviar a Finanzas.', greatest(s.danado, 0) - v_ya;
      end if;
      v_nuevas := v_n;
    else
      if v_n > greatest(s.danado, 0) then
        raise exception 'Solo hay % unidades defectuosas en esa bodega.', greatest(s.danado, 0);
      end if;
      v_ya := least(v_ya, v_n);
      v_nuevas := v_n - v_ya;
      v_cambios := jsonb_build_object('fisico', -v_n, 'danado', -v_n);
      v_referencia := 'Defectuoso: baja';
      update wms_stock set danado_registrado = greatest(danado_registrado - v_ya, 0) where sku_maestro_id = p_sku and bodega_id = p_bodega;
      -- Los registros de esas unidades (los más viejos primero, los de esta bodega antes) ya no tienen nada en dañado.
      v_quedan := v_ya;
      for f in
        select id, en_danado from wms_diferencias
        where sku_maestro_id = p_sku and en_danado > 0 and anulado_en is null
        order by (bodega_id = p_bodega) desc nulls last, creado_en for update
      loop
        exit when v_quedan <= 0;
        update wms_diferencias set en_danado = f.en_danado - least(v_quedan, f.en_danado) where id = f.id;
        v_quedan := v_quedan - least(v_quedan, f.en_danado);
      end loop;
    end if;
  end if;

  if v_nuevas > 0 then
    insert into wms_diferencias (
      pais_id, origen, motivo, tienda, asume, sku_maestro_id, producto, unidades, descripcion, pruebas, pedido, guia, transportista,
      fecha_devolucion, culpa_nuestra, bodega_id, creado_por, creado_por_nombre, en_danado
    ) values (
      (p_registro ->> 'pais_id')::uuid, p_registro ->> 'origen', p_registro ->> 'motivo', p_registro ->> 'tienda', p_registro ->> 'asume', p_sku,
      p_registro ->> 'producto', v_nuevas, btrim(p_nota), coalesce(p_registro -> 'pruebas', '[]'::jsonb), p_registro ->> 'pedido', p_registro ->> 'guia',
      p_registro ->> 'transportista', (p_registro ->> 'fecha_devolucion')::date, coalesce((p_registro ->> 'culpa_nuestra')::boolean, false), p_bodega,
      p_usuario, p_registro ->> 'creado_por_nombre',
      case when p_hacia = 'danado' or (p_desde = 'danado' and p_hacia = 'igual') then v_nuevas else 0 end
    ) returning id, numero into v_id, v_numero;
  end if;

  if v_cambios is not null then
    perform wms_aplicar_cambios(p_sku, p_bodega, v_cambios);
    insert into wms_movimientos (sku_maestro_id, bodega_id, tipo, cambios, origen, referencia, motivo, usuario_id)
    values (p_sku, p_bodega, case when p_hacia = 'fuera' then 'salida' else 'ajuste' end, v_cambios, 'manual',
      v_referencia || case when v_numero is null then '' else ' · DIF-' || lpad(v_numero::text, greatest(4, length(v_numero::text)), '0') end,
      btrim(p_nota), p_usuario);
  end if;
  -- Después de mover las unidades: lo registrado nunca pasa de lo dañado (disparador de abajo).
  if v_nuevas > 0 and (p_hacia = 'danado' or (p_desde = 'danado' and p_hacia = 'igual')) then
    perform wms_danado_registrado(p_sku, p_bodega, v_nuevas);
  end if;

  return jsonb_build_object('id', v_id, 'numero', v_numero, 'registradas', v_nuevas, 'unidades', v_n);
end;
$$;

-- 2 -------------------------------------------------------------------------------------------
-- Retiene unidades (salen del disponible, siguen en el físico) o las devuelve a disponible.
create or replace function wms_retener(p_sku uuid, p_bodega uuid, p_accion text, p_cantidad integer, p_motivo text, p_usuario uuid default null) returns uuid
language plpgsql as $$
declare
  s wms_stock%rowtype;
  v_cambios jsonb;
  v_id uuid;
begin
  if p_accion not in ('retener', 'liberar') then
    raise exception 'Acción no válida: %.', p_accion;
  end if;
  if p_cantidad is null or p_cantidad <= 0 then
    raise exception 'La cantidad debe ser mayor que cero.';
  end if;
  if coalesce(btrim(p_motivo), '') = '' then
    raise exception 'Escribe el motivo.';
  end if;
  perform wms_exigir_stock_simple(p_sku, p_bodega);
  select * into s from wms_stock where sku_maestro_id = p_sku and bodega_id = p_bodega for update;
  if p_accion = 'retener' and p_cantidad > greatest(coalesce(s.disponible, 0), 0) then
    raise exception 'Solo hay % unidades disponibles en esa bodega.', greatest(coalesce(s.disponible, 0), 0);
  end if;
  if p_accion = 'liberar' and p_cantidad > greatest(coalesce(s.retenido, 0), 0) then
    raise exception 'Solo hay % unidades retenidas en esa bodega.', greatest(coalesce(s.retenido, 0), 0);
  end if;
  v_cambios := jsonb_build_object('retenido', case p_accion when 'retener' then p_cantidad else -p_cantidad end);
  perform wms_aplicar_cambios(p_sku, p_bodega, v_cambios);
  insert into wms_movimientos (sku_maestro_id, bodega_id, tipo, cambios, origen, referencia, motivo, usuario_id)
  values (p_sku, p_bodega, 'ajuste', v_cambios, 'manual', case p_accion when 'retener' then 'Retenido' else 'Retenido: vuelve a disponible' end, btrim(p_motivo), p_usuario)
  returning id into v_id;
  return v_id;
end;
$$;

-- 5: anular un registro y anotar que unas dañadas ya lo tienen ----------------------------------
-- Suma (o quita) unidades a «ya registradas» de un producto. Al quitar, primero en su bodega y, si se transfirieron, en las demás del país.
create or replace function wms_danado_registrado(p_sku uuid, p_bodega uuid, p_unidades integer) returns void
language plpgsql as $$
declare
  f record;
  v_quedan integer := -p_unidades;
  v_quita integer;
begin
  if p_unidades > 0 then
    update wms_stock set danado_registrado = least(greatest(danado, 0), greatest(danado_registrado, 0) + p_unidades) where sku_maestro_id = p_sku and bodega_id = p_bodega;
    return;
  end if;
  for f in
    select s.bodega_id, s.danado_registrado from wms_stock s join wms_bodegas b on b.id = s.bodega_id
    where s.sku_maestro_id = p_sku and s.danado_registrado > 0 and b.pais_id = (select pais_id from wms_bodegas where id = p_bodega)
    order by (s.bodega_id = p_bodega) desc, s.bodega_id
    for update of s
  loop
    exit when v_quedan <= 0;
    v_quita := least(v_quedan, f.danado_registrado);
    update wms_stock set danado_registrado = danado_registrado - v_quita where sku_maestro_id = p_sku and bodega_id = f.bodega_id;
    v_quedan := v_quedan - v_quita;
  end loop;
end;
$$;

-- Lo registrado nunca pasa de lo que queda dañado, sea cual sea el camino por el que salgan las unidades (volver a disponible, baja, ajuste).
create or replace function wms_stock_tope_registrado() returns trigger
language plpgsql as $$
begin
  if new.danado_registrado > greatest(new.danado, 0) then
    new.danado_registrado := greatest(new.danado, 0);
  end if;
  return new;
end;
$$;
drop trigger if exists wms_stock_tope_registrado on wms_stock;
create trigger wms_stock_tope_registrado before update on wms_stock for each row execute function wms_stock_tope_registrado();

-- Transferir dañados (0372): lo que ya se envió a Finanzas viaja con sus unidades.
create or replace function wms_transferir_danado(
  p_sku uuid,
  p_desde uuid,
  p_hacia uuid,
  p_cantidad integer,
  p_motivo text,
  p_usuario uuid default null
) returns void
language plpgsql as $$
declare
  d record;
  h record;
  v_maneja boolean;
  v_tipo text;
  v_danado integer;
  v_registrado integer;
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
begin
  if p_cantidad is null or p_cantidad <= 0 then
    raise exception 'La cantidad debe ser mayor que cero.';
  end if;
  if p_desde = p_hacia then
    raise exception 'La bodega de origen y la de destino son la misma.';
  end if;
  select id, nombre, tipo, pais_id into d from wms_bodegas where id = p_desde;
  select id, nombre, tipo, pais_id into h from wms_bodegas where id = p_hacia;
  if d.id is null or h.id is null then
    raise exception 'Una de las bodegas no existe.';
  end if;
  if d.tipo <> 'propia' or h.tipo <> 'propia' then
    raise exception 'Las dos bodegas tienen que ser propias: el stock de una externa solo lo cambia la sincronización.';
  end if;
  if d.pais_id is distinct from h.pais_id then
    raise exception 'Las dos bodegas tienen que ser del mismo país.';
  end if;
  select maneja_vencimiento, tipo into v_maneja, v_tipo from skus_maestros where id = p_sku;
  if not found then
    raise exception 'El SKU maestro no existe.';
  end if;
  if v_tipo = 'combo' then
    raise exception 'Un producto compuesto no guarda stock.';
  end if;
  if v_maneja then
    raise exception 'Este producto maneja vencimiento: sus lotes se mueven con un traslado por lote.';
  end if;

  select danado, danado_registrado into v_danado, v_registrado from wms_stock where sku_maestro_id = p_sku and bodega_id = p_desde for update;
  if p_cantidad > greatest(coalesce(v_danado, 0), 0) then
    raise exception 'En % solo hay % unidades dañadas.', d.nombre, greatest(coalesce(v_danado, 0), 0);
  end if;

  perform wms_aplicar_cambios(p_sku, p_desde, jsonb_build_object('fisico', -p_cantidad, 'danado', -p_cantidad));
  perform wms_aplicar_cambios(p_sku, p_hacia, jsonb_build_object('fisico', p_cantidad, 'danado', p_cantidad));

  -- Las que ya no caben como registradas en el origen se fueron con el traslado: en el destino siguen registradas.
  v_registrado := greatest(coalesce(v_registrado, 0) - (v_danado - p_cantidad), 0);
  if v_registrado > 0 then
    perform wms_danado_registrado(p_sku, p_hacia, v_registrado);
  end if;

  insert into wms_movimientos (sku_maestro_id, bodega_id, tipo, cambios, origen, referencia, motivo, usuario_id)
  values
    (p_sku, p_desde, 'salida', jsonb_build_object('fisico', -p_cantidad, 'danado', -p_cantidad), 'transferencia', 'Defectuoso: traslado a ' || h.nombre, v_motivo, p_usuario),
    (p_sku, p_hacia, 'entrada', jsonb_build_object('fisico', p_cantidad, 'danado', p_cantidad), 'transferencia', 'Defectuoso: traslado desde ' || d.nombre, v_motivo, p_usuario);
end;
$$;

revoke all on function wms_exigir_stock_simple(uuid, uuid) from public, anon, authenticated;
revoke all on function wms_registrar_perdida(uuid, uuid, integer, text, text, text, uuid, jsonb) from public, anon, authenticated;
revoke all on function wms_retener(uuid, uuid, text, integer, text, uuid) from public, anon, authenticated;
revoke all on function wms_danado_registrado(uuid, uuid, integer) from public, anon, authenticated;
revoke all on function wms_transferir_danado(uuid, uuid, uuid, integer, text, uuid) from public, anon, authenticated;

notify pgrst, 'reload schema';

-- Revisión: «quedó» y, hoy, 42 dañadas en Panamá: 10 registradas y 32 por enviar.
select case when exists (select 1 from pg_proc where proname = 'wms_registrar_perdida') and exists (select 1 from pg_proc where proname = 'wms_retener') then 'quedó: 1072' else 'FALTA' end as revision,
  sum(s.danado) as danadas, sum(s.danado_registrado) as registradas, sum(s.danado - s.danado_registrado) as por_enviar
from wms_stock s join wms_bodegas b on b.id = s.bodega_id join paises p on p.id = b.pais_id
where p.codigo = 'PA' and b.tipo = 'propia' and s.danado > 0;
