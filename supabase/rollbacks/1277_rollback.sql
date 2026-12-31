-- Reversa de 1277_cobros_varios_pagos_y_propinas.sql. Antes solo cabía un pago por pedido: si alguno tiene dos o más, se detiene y dice cuáles; se desconcilian en
-- la pantalla y se corre otra vez. Las propinas vuelven a contar dentro de lo cobrado; lo que ya quedó en un pago semanal se queda allá.
do $$
declare
  v text;
begin
  select string_agg('#' || numero, ', ') into v from (select numero from cob_pedidos group by orden_id, numero having count(*) > 1 limit 20) t;
  if v is not null then raise exception 'Hay pedidos con varios pagos: %', v; end if;
end;
$$;
drop function if exists cob_marcar_propina(uuid, numeric);
drop function if exists cob_cerrar_incompleto(uuid, text, text);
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
    select p.unidad_id, coalesce(p_nombres ->> p.unidad_id::text, u.nombre) as nombre, u.entidad_id, sum(p.cobrado) as monto from cob_pedidos p join fin_unidades u on u.id = p.unidad_id
    where p.linea_id = p_linea and not (p.unidad_id = any (p_propias)) group by 1, 2, 3 having sum(p.cobrado) > 0 order by 2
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

create or replace function cob_poner_pedidos(p_linea uuid, p_pedidos jsonb, p_motivo text, p_nombre text) returns void
language plpgsql as $$
begin
  if exists (select 1 from jsonb_array_elements(p_pedidos) x join conc_fuentes_cobro c on c.id = (x ->> 'cobro_id')::uuid where c.linea_id is distinct from p_linea or exists (select 1 from cob_pedidos p where p.cobro_id = c.id)) then
    raise exception 'COBROS: una de esas transacciones ya se usó';
  end if;
  insert into cob_pedidos (orden_id, linea_id, cobro_id, comprobante_id, numero, unidad_id, esperado, cobrado, motivo, por_nombre)
  select (x ->> 'orden_id')::uuid, p_linea, (x ->> 'cobro_id')::uuid, (x ->> 'comprobante_id')::uuid, x ->> 'numero', (x ->> 'unidad_id')::uuid, (x ->> 'esperado')::numeric, (x ->> 'cobrado')::numeric, p_motivo, p_nombre
  from jsonb_array_elements(p_pedidos) x;
  update cob_comprobantes set linea_id = p_linea where linea_id is null and id in (select (x ->> 'comprobante_id')::uuid from jsonb_array_elements(p_pedidos) x);
  update conc_fuentes_cobro set cruce_motivo = null where id in (select (x ->> 'cobro_id')::uuid from jsonb_array_elements(p_pedidos) x);
  update cob_lineas c set siguen_pagados = coalesce((select array_agg(n) from unnest(c.siguen_pagados) n where n not in (select '#' || (x ->> 'numero') from jsonb_array_elements(p_pedidos) x)), '{}') where linea_id = p_linea;
end;
$$;

create or replace function cob_desconciliar(p_linea uuid, p_motivo text, p_pagados text[], p_por uuid, p_nombre text) returns void
language plpgsql as $$
begin
  perform 1 from conc_lineas where id = p_linea for update;
  if exists (select 1 from cob_pedidos where linea_id = p_linea and (acreditado_en is not null or acreditando_en is not null)) then
    raise exception 'COBROS: todavía hay pedidos acreditados con esta línea';
  end if;
  delete from cob_pedidos where linea_id = p_linea;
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
begin
  select linea_id into v_linea from conc_fuentes_cobro where id = p_cobro;
  perform 1 from conc_lineas where id = v_linea for update;
  if exists (select 1 from cob_pedidos where cobro_id = p_cobro and (acreditado_en is not null or acreditando_en is not null)) then
    raise exception 'COBROS: todavía hay pedidos acreditados con esta transacción';
  end if;
  update cob_comprobantes set linea_id = null where id in (select comprobante_id from cob_pedidos where cobro_id = p_cobro and comprobante_id is not null);
  delete from cob_pedidos where cobro_id = p_cobro;
  update conc_fuentes_cobro set no_cruzar = true, cruce_motivo = left(p_datos ->> 'motivo', 300) where id = p_cobro;
  -- La deuda entre tiendas de ese depósito se vuelve a sacar con los pedidos que le quedan.
  delete from fin_tiendas_cuentas d where d.origen_clave like 'cobros:' || v_linea || ':%'
    and not exists (select 1 from cob_pedidos p where p.linea_id = v_linea and d.origen_clave = 'cobros:' || v_linea || ':' || p.unidad_id);
  perform cob_deuda_de_linea(v_linea, array(select jsonb_array_elements_text(coalesce(p_datos -> 'propias', '[]'))::uuid), (p_datos ->> 'deudor')::uuid, p_datos -> 'nombres', (p_datos ->> 'por')::uuid, p_datos ->> 'por_nombre');
  update cob_lineas set siguen_pagados = array(select distinct unnest(siguen_pagados || array(select jsonb_array_elements_text(coalesce(p_datos -> 'pagados', '[]'))))), actualizado_en = now() where linea_id = v_linea;
end;
$$;

drop function if exists cob_reabrir_ordenes(uuid[]);
update cob_pedidos set cobrado = cobrado + propina where propina > 0;
drop index if exists cob_pedidos_propina;
drop index if exists cob_pedidos_pago;
drop index if exists cob_pedidos_orden;
alter table cob_pedidos drop constraint if exists cob_pedidos_pkey;
alter table cob_pedidos add primary key (orden_id);
alter table cob_pedidos drop column if exists id, drop column if exists parcial, drop column if exists propina, drop column if exists propina_para, drop column if exists propina_semana;
alter table if exists rep_cargas drop column if exists repetidas;
notify pgrst, 'reload schema';
