-- Reversa de 1217: quita la función y las columnas de «contado» y deja `wms_registrar_conteo` como estaba (la de la migración 0214).
drop function if exists wms_ultimo_conteo(uuid[], uuid[]);
alter table wms_stock drop column if exists contado_en;
alter table wms_stock drop column if exists contado_por;
create or replace function wms_registrar_conteo(
  p_bodega uuid,
  p_items jsonb,
  p_referencia text default null,
  p_usuario uuid default null
) returns jsonb
language plpgsql as $$
declare
  v_bodega record;
  v_conteo uuid;
  v_item jsonb;
  v_lote jsonb;
  v_sku uuid;
  v_maneja boolean;
  v_clase text;
  v_tipo text;
  v_actual integer;
  v_contado integer;
  v_lote_id uuid;
  v_codigo text;
  v_venc date;
  v_nombrados uuid[];
  v_resto record;
  v_motivo text;
  v_productos integer := 0;
  v_ajustes integer := 0;
begin
  select tipo, activa into v_bodega from wms_bodegas where id = p_bodega;
  if not found then raise exception 'La bodega no existe.'; end if;
  if v_bodega.tipo <> 'propia' or not v_bodega.activa then
    raise exception 'El levantamiento se hace en una bodega propia y activa.';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'No hay productos contados.';
  end if;

  insert into wms_conteos (bodega_id, referencia, usuario_id) values (p_bodega, nullif(btrim(p_referencia), ''), p_usuario)
  returning id into v_conteo;
  v_motivo := 'Conteo físico' || coalesce(' · ' || nullif(btrim(p_referencia), ''), '');

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_sku := (v_item->>'sku')::uuid;
    select maneja_vencimiento, clase, tipo into v_maneja, v_clase, v_tipo from skus_maestros where id = v_sku;
    if not found then raise exception 'Un producto contado no existe.'; end if;
    if v_tipo = 'combo' or v_clase = 'test' then continue; end if;
    v_productos := v_productos + 1;

    if not v_maneja then
      v_contado := (v_item->>'cantidad')::integer;
      if v_contado is null or v_contado < 0 then raise exception 'Una cantidad contada no es válida.'; end if;
      select coalesce(fisico, 0) into v_actual from wms_stock where sku_maestro_id = v_sku and bodega_id = p_bodega;
      v_actual := coalesce(v_actual, 0);
      if v_contado <> v_actual then
        perform wms_registrar_movimiento(v_sku, p_bodega, 'ajuste', v_contado - v_actual, null, 'conteo', v_conteo::text, v_motivo, p_usuario);
        v_ajustes := v_ajustes + 1;
      end if;
    else
      v_nombrados := '{}';
      for v_lote in select * from jsonb_array_elements(coalesce(v_item->'lotes', '[]'::jsonb)) loop
        v_codigo := btrim(coalesce(v_lote->>'codigo', ''));
        v_contado := (v_lote->>'cantidad')::integer;
        v_venc := nullif(v_lote->>'vencimiento', '')::date;
        if v_codigo = '' then raise exception 'Falta el código de un lote.'; end if;
        if v_contado is null or v_contado < 0 then raise exception 'Una cantidad contada no es válida.'; end if;
        select id into v_lote_id from wms_lotes where sku_maestro_id = v_sku and lower(btrim(codigo)) = lower(v_codigo);
        if v_lote_id is null then
          if v_venc is null then raise exception 'El lote % es nuevo: indica su fecha de vencimiento.', v_codigo; end if;
          if v_contado > 0 then
            perform wms_registrar_movimiento(v_sku, p_bodega, 'entrada', v_contado, null, 'conteo', v_conteo::text, v_motivo, p_usuario, null, v_codigo, v_venc);
            v_ajustes := v_ajustes + 1;
            select id into v_lote_id from wms_lotes where sku_maestro_id = v_sku and lower(btrim(codigo)) = lower(v_codigo);
          end if;
        else
          if v_venc is not null and v_venc <> (select fecha_vencimiento from wms_lotes where id = v_lote_id) then
            raise exception 'El lote % ya existe con otra fecha de vencimiento.', v_codigo;
          end if;
          select coalesce(cantidad, 0) into v_actual from wms_stock_lote where lote_id = v_lote_id and bodega_id = p_bodega;
          v_actual := coalesce(v_actual, 0);
          if v_contado <> v_actual then
            perform wms_registrar_movimiento(v_sku, p_bodega, 'ajuste', v_contado - v_actual, null, 'conteo', v_conteo::text, v_motivo, p_usuario, v_lote_id);
            v_ajustes := v_ajustes + 1;
          end if;
        end if;
        if v_lote_id is not null then v_nombrados := v_nombrados || v_lote_id; end if;
      end loop;
      -- Lo que había en lotes que no se nombraron, queda en cero.
      for v_resto in
        select s.lote_id, s.cantidad from wms_stock_lote s join wms_lotes l on l.id = s.lote_id
         where l.sku_maestro_id = v_sku and s.bodega_id = p_bodega and s.cantidad <> 0 and not (s.lote_id = any (v_nombrados))
      loop
        perform wms_registrar_movimiento(v_sku, p_bodega, 'ajuste', -v_resto.cantidad, null, 'conteo', v_conteo::text, v_motivo, p_usuario, v_resto.lote_id);
        v_ajustes := v_ajustes + 1;
      end loop;
    end if;
  end loop;

  update wms_conteos set productos = v_productos, ajustes = v_ajustes where id = v_conteo;
  return jsonb_build_object('conteo', v_conteo, 'productos', v_productos, 'ajustes', v_ajustes);
end;
$$;
notify pgrst, 'reload schema';
