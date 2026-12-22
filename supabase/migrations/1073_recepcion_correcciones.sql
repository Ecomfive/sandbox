-- Corregir lo recibido (22 dic 2026, pedido de Dinora vía Jhokser): si al recibir una compra se escribió mal cuánto llegó, la persona a cargo del inventario lo corrige desde
-- Recepción › Recibidas. La corrección ajusta el inventario por la diferencia, cambia la cantidad recibida de la línea, queda anotada con su motivo (aquí, `wms_recepcion_correcciones`)
-- y le avisa a María José y a Francis, que trabajan con esos números (costos y mermas).

-- 1) Cada corrección: qué había, qué quedó, por qué y quién. Solo el servidor la toca (RLS sin políticas).
create table if not exists wms_recepcion_correcciones (
  id uuid primary key default uuid_v7(),
  compra_id uuid not null references wms_compras(id) on delete cascade,
  compra_item_id uuid not null references wms_compra_items(id) on delete cascade,
  compra_codigo text,
  sku_maestro_id uuid not null references skus_maestros(id),
  producto text not null,
  bodega_id uuid references wms_bodegas(id),
  pedida integer not null,
  antes integer not null,
  despues integer not null,
  -- La línea se había marcado «ya estaba contada»: se cambió el número, sin tocar el inventario.
  sin_inventario boolean not null default false,
  motivo text not null check (length(btrim(motivo)) between 3 and 300),
  movimiento_id uuid,
  creado_por uuid,
  creado_por_nombre text,
  creado_en timestamptz not null default now()
);
create index if not exists wms_recepcion_correcciones_linea on wms_recepcion_correcciones (compra_item_id, creado_en desc);
create index if not exists wms_recepcion_correcciones_recientes on wms_recepcion_correcciones (creado_en desc);
alter table wms_recepcion_correcciones enable row level security;

-- 2) Quién recibe el aviso: el mismo registro de los avisos de Compras (Configuración › «Avisos de Compras»). De entrada, María José y Francis Aponte, por su nombre completo.
alter table compras_avisos_destinatarios drop constraint if exists compras_avisos_destinatarios_evento_check;
alter table compras_avisos_destinatarios add constraint compras_avisos_destinatarios_evento_check
  check (evento in ('llegada_puerto', 'llegada_bodega', 'pago_adelantado', 'novedad_servientrega', 'recepcion_corregida'));

insert into compras_avisos_destinatarios (evento, perfil_id)
select 'recepcion_corregida', p.id from perfiles p
where p.activo and (p.nombre ilike 'Mar_a Jos_ Aponte' or p.nombre ilike 'Francis Aponte')
on conflict do nothing;

-- 3) Corrige lo recibido de una línea de compra, todo o nada: ajusta el inventario de la bodega donde entró por la diferencia, cambia `cantidad_recibida`, deja la nota en la línea y
-- guarda la corrección. Una línea que se marcó «ya estaba contada» (sin bodega) solo cambia el número. Un producto con vencimiento se ajusta en el lote en que entró.
create or replace function wms_corregir_recepcion(p_item uuid, p_cantidad integer, p_motivo text, p_usuario uuid default null, p_usuario_nombre text default null) returns jsonb
language plpgsql as $$
declare
  v_l record;
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
  v_delta integer;
  v_ref text;
  v_lote uuid;
  v_lotes integer;
  v_mov uuid;
  v_id uuid;
  v_sin boolean;
begin
  if v_motivo is null or length(v_motivo) < 3 then raise exception 'Escribe por qué se corrige lo recibido.'; end if;
  if length(v_motivo) > 300 then raise exception 'El motivo es muy largo (máximo 300 letras).'; end if;
  if p_cantidad is null or p_cantidad < 0 or p_cantidad > 1000000 then raise exception 'La cantidad no es válida.'; end if;

  select i.id, i.compra_id, i.sku_maestro_id, i.cantidad_pedida, i.cantidad_recibida, i.bodega_id, c.codigo as compra_codigo, s.codigo, s.nombre, s.maneja_vencimiento
    into v_l
    from wms_compra_items i
    join wms_compras c on c.id = i.compra_id
    join skus_maestros s on s.id = i.sku_maestro_id
    where i.id = p_item
    for update of i;
  if not found then raise exception 'Ese producto no existe.'; end if;
  if v_l.cantidad_recibida is null then raise exception 'Ese producto todavía no se recibió.'; end if;
  if p_cantidad = v_l.cantidad_recibida then raise exception 'Esa ya es la cantidad recibida.'; end if;

  v_delta := p_cantidad - v_l.cantidad_recibida;
  v_sin := v_l.bodega_id is null;
  v_ref := coalesce(v_l.compra_codigo, 'Compra');

  if not v_sin then
    if not exists (select 1 from wms_bodegas where id = v_l.bodega_id and tipo = 'propia') then
      raise exception 'La bodega donde entró ya no es una bodega propia.';
    end if;
    if v_l.maneja_vencimiento then
      select count(distinct m.lote_id), min(m.lote_id::text)::uuid into v_lotes, v_lote
        from wms_movimientos m
        where m.origen = 'compra' and m.referencia = v_ref and m.sku_maestro_id = v_l.sku_maestro_id and m.bodega_id = v_l.bodega_id and m.tipo in ('entrada', 'ajuste') and m.lote_id is not null;
      if v_lotes is distinct from 1 then
        raise exception '% maneja vencimiento y no se pudo saber de qué lote entró: corrígelo desde su ficha de Inventario, por lote.', v_l.codigo;
      end if;
    end if;
    v_mov := wms_registrar_movimiento(v_l.sku_maestro_id, v_l.bodega_id, 'ajuste', v_delta, null, 'compra', v_ref, 'Corrección de recepción · ' || v_motivo, p_usuario, v_lote);
  end if;

  update wms_compra_items
    set cantidad_recibida = p_cantidad,
        notas = concat_ws(' · ', nullif(notas, ''), format('Recepción corregida de %s a %s: %s', v_l.cantidad_recibida, p_cantidad, v_motivo)),
        actualizado_en = now()
    where id = v_l.id;

  insert into wms_recepcion_correcciones (compra_id, compra_item_id, compra_codigo, sku_maestro_id, producto, bodega_id, pedida, antes, despues, sin_inventario, motivo, movimiento_id, creado_por, creado_por_nombre)
  values (v_l.compra_id, v_l.id, v_l.compra_codigo, v_l.sku_maestro_id, left(v_l.codigo || ' · ' || v_l.nombre, 300), v_l.bodega_id, v_l.cantidad_pedida, v_l.cantidad_recibida, p_cantidad, v_sin, v_motivo, v_mov, p_usuario, left(p_usuario_nombre, 120))
  returning id into v_id;

  return jsonb_build_object(
    'id', v_id, 'compra_id', v_l.compra_id, 'compra_codigo', v_l.compra_codigo, 'sku', v_l.sku_maestro_id, 'producto', left(v_l.codigo || ' · ' || v_l.nombre, 300),
    'bodega_id', v_l.bodega_id, 'pedida', v_l.cantidad_pedida, 'antes', v_l.cantidad_recibida, 'despues', p_cantidad, 'delta', v_delta, 'sin_inventario', v_sin
  );
end;
$$;

revoke all on function wms_corregir_recepcion(uuid, integer, text, uuid, text) from public, anon, authenticated;

notify pgrst, 'reload schema';

select 'quedó: wms_recepcion_correcciones' as resultado, (select count(*) from wms_recepcion_correcciones) as correcciones,
  (select string_agg(p.nombre, ', ') from compras_avisos_destinatarios d join perfiles p on p.id = d.perfil_id where d.evento = 'recepcion_corregida') as recibe_el_aviso;
