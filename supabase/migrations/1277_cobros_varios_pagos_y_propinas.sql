-- Cobros de tiendas: un pedido con varios pagos, y la propina del repartidor aparte de la venta (31 dic 2026, pedido de María José).
--   cob_pedidos: una fila por PAGO de un pedido (antes, una por pedido). `parcial`: el pedido todavía no completa su venta y no se acredita.
--   `propina`: lo que el cliente pagó de más para el repartidor; `cobrado` es solo lo de la venta. `propina_para` y `propina_semana`: en qué pago semanal quedó.
-- Se puede correr de nuevo sin efecto. Reversa: supabase/rollbacks/1277_rollback.sql.

alter table cob_pedidos add column if not exists id uuid not null default gen_random_uuid();
do $$
declare
  v_llave text;
begin
  select c.conname into v_llave from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
  where c.conrelid = 'cob_pedidos'::regclass and c.contype = 'p' and a.attname = 'orden_id';
  if v_llave is not null then
    execute format('alter table cob_pedidos drop constraint %I', v_llave);
    alter table cob_pedidos add primary key (id);
  end if;
end;
$$;
create index if not exists cob_pedidos_orden on cob_pedidos (orden_id);
-- El mismo pedido no va dos veces en la misma línea con la misma transacción.
create unique index if not exists cob_pedidos_pago on cob_pedidos (orden_id, linea_id, coalesce(cobro_id, '00000000-0000-0000-0000-000000000000'::uuid));
alter table cob_pedidos add column if not exists parcial boolean not null default false;
alter table cob_pedidos add column if not exists propina numeric(14, 2) not null default 0 check (propina >= 0);
alter table cob_pedidos add column if not exists propina_para text;
alter table cob_pedidos add column if not exists propina_semana date;
create index if not exists cob_pedidos_propina on cob_pedidos (creado_en) where propina > 0 and propina_semana is null;

-- La deuda entre tiendas cuenta también la propina: la tienda del pedido es la que se la paga al repartidor.
create or replace function cob_deuda_de_linea(p_linea uuid, p_propias uuid[], p_deudor uuid, p_nombres jsonb, p_por uuid, p_nombre text) returns void
language plpgsql as $$
declare
  r record;
  v_avisos text[];
  v_deudor uuid;
  v_fecha date;
begin
  select fecha into v_fecha from conc_lineas where id = p_linea;
  select coalesce(array_agg(a order by n), '{}') into v_avisos from cob_lineas c, unnest(c.avisos) with ordinality x(a, n)
  where c.linea_id = p_linea and a not like 'Elige qué tienda le debe este dinero%' and a not like '%: quedó anotado que % se los debe';
  for r in
    select p.unidad_id, coalesce(p_nombres ->> p.unidad_id::text, u.nombre) as nombre, u.entidad_id, sum(p.cobrado + p.propina) as monto from cob_pedidos p join fin_unidades u on u.id = p.unidad_id
    where p.linea_id = p_linea and not (p.unidad_id = any (p_propias)) group by 1, 2, 3 having sum(p.cobrado + p.propina) > 0 order by 2
  loop
    select deudor_unidad_id into v_deudor from fin_tiendas_cuentas where origen_clave = 'cobros:' || p_linea || ':' || r.unidad_id;
    if found then
      update fin_tiendas_cuentas set monto = r.monto where origen_clave = 'cobros:' || p_linea || ':' || r.unidad_id;
    elsif p_deudor is not null and p_deudor <> r.unidad_id then
      v_deudor := p_deudor;
      insert into fin_tiendas_cuentas (entidad_id, acreedor_unidad_id, deudor_unidad_id, tipo, fecha, monto, concepto, origen, origen_clave, creado_por, creado_por_nombre)
      values (r.entidad_id, r.unidad_id, p_deudor, 'cargo', v_fecha, r.monto, 'Cobros de ' || r.nombre || ' que entraron en la cuenta de ' || (p_nombres ->> p_deudor::text), 'sistema', 'cobros:' || p_linea || ':' || r.unidad_id, p_por, p_nombre);
    else
      v_deudor := null;
    end if;
    v_avisos := v_avisos || case when v_deudor is null
      then 'Elige qué tienda le debe este dinero: $' || to_char(r.monto, 'FM999999990.00') || ' de ' || r.nombre
      else '$' || to_char(r.monto, 'FM999999990.00') || ' de ' || r.nombre || ': quedó anotado que ' || coalesce(p_nombres ->> v_deudor::text, (select nombre from fin_unidades where id = v_deudor)) || ' se los debe' end;
  end loop;
  update cob_lineas set avisos = v_avisos where linea_id = p_linea;
end;
$$;

-- Los pagos que trae una línea. Un pedido acepta otro pago mientras lo que entró no cubra su venta; una transacción, de una sola línea.
create or replace function cob_poner_pedidos(p_linea uuid, p_pedidos jsonb, p_motivo text, p_nombre text) returns void
language plpgsql as $$
declare
  x jsonb;
  v_orden uuid;
  v_esperado numeric;
  v_ya numeric;
  v_cuantos integer;
  v_cerrado boolean;
  v_acreditado timestamptz;
  v_pagado timestamptz;
  v_pagado_por text;
begin
  if exists (select 1 from jsonb_array_elements(p_pedidos) e join conc_fuentes_cobro c on c.id = (e ->> 'cobro_id')::uuid where c.linea_id is distinct from p_linea or exists (select 1 from cob_pedidos p where p.cobro_id = c.id)) then
    raise exception 'COBROS: una de esas transacciones ya se usó';
  end if;
  for x in select value from jsonb_array_elements(p_pedidos) order by value ->> 'orden_id' loop
    v_orden := (x ->> 'orden_id')::uuid;
    v_esperado := (x ->> 'esperado')::numeric;
    -- Dos personas que le ponen un pago al mismo pedido van una detrás de otra.
    perform 1 from ven_ordenes where id = v_orden for update;
    select count(*), coalesce(sum(cobrado), 0), coalesce(bool_or(not parcial), false), max(acreditado_en), max(pagado_en), max(pagado_por_nombre)
      into v_cuantos, v_ya, v_cerrado, v_acreditado, v_pagado, v_pagado_por from cob_pedidos where orden_id = v_orden;
    if v_cuantos > 0 and v_ya >= v_esperado then
      raise exception 'COBROS: el pedido #% ya está cobrado completo', x ->> 'numero';
    end if;
    -- Si el pedido ya estaba acreditado (se había aceptado una diferencia), este pago entra acreditado también.
    insert into cob_pedidos (orden_id, linea_id, cobro_id, comprobante_id, numero, unidad_id, esperado, cobrado, propina, motivo, por_nombre, acreditando_en, acreditado_en, pagado_en, pagado_por_nombre)
    values (v_orden, p_linea, (x ->> 'cobro_id')::uuid, (x ->> 'comprobante_id')::uuid, x ->> 'numero', (x ->> 'unidad_id')::uuid, v_esperado, (x ->> 'cobrado')::numeric, coalesce((x ->> 'propina')::numeric, 0), p_motivo, p_nombre,
      v_acreditado, v_acreditado, v_pagado, v_pagado_por);
    update cob_pedidos set parcial = coalesce((x ->> 'parcial')::boolean, false) and not v_cerrado and v_ya + (x ->> 'cobrado')::numeric < v_esperado where orden_id = v_orden;
  end loop;
  update cob_comprobantes set linea_id = p_linea where linea_id is null and id in (select (e ->> 'comprobante_id')::uuid from jsonb_array_elements(p_pedidos) e);
  update conc_fuentes_cobro set cruce_motivo = null where id in (select (e ->> 'cobro_id')::uuid from jsonb_array_elements(p_pedidos) e);
  update cob_lineas c set siguen_pagados = coalesce((select array_agg(n) from unnest(c.siguen_pagados) n where n not in (select '#' || (e ->> 'numero') from jsonb_array_elements(p_pedidos) e)), '{}') where linea_id = p_linea;
end;
$$;

-- Al quitar un pago, los otros del mismo pedido dejan de estar acreditados: si ya no cubren la venta, el pedido vuelve a «Pago incompleto».
create or replace function cob_reabrir_ordenes(p_ordenes uuid[]) returns void
language sql as $$
  update cob_pedidos p set parcial = s.suma < p.esperado, acreditado_en = null, acreditando_en = null, acreditado_error = null
  from (select orden_id, sum(cobrado) as suma from cob_pedidos where orden_id = any (p_ordenes) group by orden_id) s
  where p.orden_id = s.orden_id;
$$;

create or replace function cob_desconciliar(p_linea uuid, p_motivo text, p_pagados text[], p_por uuid, p_nombre text) returns void
language plpgsql as $$
declare
  v_ordenes uuid[];
begin
  perform 1 from conc_lineas where id = p_linea for update;
  if exists (select 1 from cob_pedidos where linea_id = p_linea and (acreditado_en is not null or acreditando_en is not null)) then
    raise exception 'COBROS: todavía hay pedidos acreditados con esta línea';
  end if;
  v_ordenes := array(select distinct orden_id from cob_pedidos where linea_id = p_linea);
  delete from cob_pedidos where linea_id = p_linea;
  perform cob_reabrir_ordenes(v_ordenes);
  update conc_fuentes_cobro set linea_id = null where linea_id = p_linea;
  update cob_comprobantes set linea_id = null where linea_id = p_linea;
  delete from fin_tiendas_cuentas where origen_clave like 'cobros:' || p_linea || ':%';
  update cob_lineas set estado = 'por_revisar', metodo = null, motivo = left(p_motivo, 600), avisos = '{}', tienda = null, ajuste = null, tipo_ingreso = null, propuesta = null, no_cruzar = true, del_excel = false,
    siguen_pagados = array(select distinct unnest(siguen_pagados || p_pagados)), por = p_por, por_nombre = p_nombre, actualizado_en = now()
  where linea_id = p_linea;
  update conc_lineas set estado = 'pendiente', conciliada_en = null, conciliada_por = null, actualizado_en = now() where id = p_linea;
end;
$$;

create or replace function cob_soltar_cobro(p_cobro uuid, p_datos jsonb) returns void
language plpgsql as $$
declare
  v_linea uuid;
  v_ordenes uuid[];
begin
  select linea_id into v_linea from conc_fuentes_cobro where id = p_cobro;
  perform 1 from conc_lineas where id = v_linea for update;
  if exists (select 1 from cob_pedidos where cobro_id = p_cobro and (acreditado_en is not null or acreditando_en is not null)) then
    raise exception 'COBROS: todavía hay pedidos acreditados con esta transacción';
  end if;
  update cob_comprobantes set linea_id = null where id in (select comprobante_id from cob_pedidos where cobro_id = p_cobro and comprobante_id is not null);
  v_ordenes := array(select distinct orden_id from cob_pedidos where cobro_id = p_cobro);
  delete from cob_pedidos where cobro_id = p_cobro;
  perform cob_reabrir_ordenes(v_ordenes);
  update conc_fuentes_cobro set no_cruzar = true, cruce_motivo = left(p_datos ->> 'motivo', 300) where id = p_cobro;
  -- La deuda entre tiendas de ese depósito se vuelve a sacar con los pedidos que le quedan.
  delete from fin_tiendas_cuentas d where d.origen_clave like 'cobros:' || v_linea || ':%'
    and not exists (select 1 from cob_pedidos p where p.linea_id = v_linea and d.origen_clave = 'cobros:' || v_linea || ':' || p.unidad_id);
  perform cob_deuda_de_linea(v_linea, array(select jsonb_array_elements_text(coalesce(p_datos -> 'propias', '[]'))::uuid), (p_datos ->> 'deudor')::uuid, p_datos -> 'nombres', (p_datos ->> 'por')::uuid, p_datos ->> 'por_nombre');
  update cob_lineas set siguen_pagados = array(select distinct unnest(siguen_pagados || array(select jsonb_array_elements_text(coalesce(p_datos -> 'pagados', '[]'))))), actualizado_en = now() where linea_id = v_linea;
end;
$$;

-- Lo que entró por un pago no cambia: solo cuánto es de la venta y cuánto propina. Con el pago ya puesto en una semana, primero se quita de allá.
create or replace function cob_marcar_propina(p_pago uuid, p_propina numeric) returns boolean
language plpgsql as $$
declare
  v cob_pedidos%rowtype;
begin
  select * into v from cob_pedidos where id = p_pago for update;
  if not found or v.propina_semana is not null or p_propina < 0 or p_propina >= v.cobrado + v.propina then return false; end if;
  update cob_pedidos set cobrado = v.cobrado + v.propina - p_propina, propina = p_propina, propina_para = null where id = p_pago;
  -- Lo que se había aceptado como diferencia de la línea era esa propina.
  if v.cobro_id is null then
    update cob_lineas set ajuste = nullif(coalesce(ajuste, 0) - (p_propina - v.propina), 0), actualizado_en = now() where linea_id = v.linea_id and ajuste is not null;
  end if;
  return true;
end;
$$;

-- Da por completo un pedido al que le falta dinero: la persona aceptó la diferencia.
create or replace function cob_cerrar_incompleto(p_orden uuid, p_motivo text, p_nombre text) returns boolean
language plpgsql as $$
begin
  perform 1 from ven_ordenes where id = p_orden for update;
  if not exists (select 1 from cob_pedidos where orden_id = p_orden and parcial) then return false; end if;
  update cob_pedidos set parcial = false, motivo = left(concat_ws(' · ', motivo, p_motivo), 600), por_nombre = p_nombre where orden_id = p_orden;
  return true;
end;
$$;

-- Prefactura de Servientrega: las guías de un archivo que ya venían cobradas en otro (la misma guía cobrada dos veces).
alter table if exists rep_cargas add column if not exists repetidas jsonb not null default '[]';

notify pgrst, 'reload schema';

-- Comprobación (cuatro filas en «sí»).
select 'varios pagos por pedido' as que, case when exists (select 1 from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey) where c.conrelid = 'cob_pedidos'::regclass and c.contype = 'p' and a.attname = 'id') then 'sí' else 'NO' end as listo
union all select 'propina aparte', case when exists (select 1 from information_schema.columns where table_name = 'cob_pedidos' and column_name = 'propina_semana') then 'sí' else 'NO' end
union all select 'funciones', case when (select count(*) from pg_proc where proname in ('cob_marcar_propina', 'cob_cerrar_incompleto', 'cob_reabrir_ordenes')) = 3 then 'sí' else 'NO' end
union all select 'guías repetidas de la prefactura', case when exists (select 1 from information_schema.columns where table_name = 'rep_cargas' and column_name = 'repetidas') then 'sí' else 'NO' end;
