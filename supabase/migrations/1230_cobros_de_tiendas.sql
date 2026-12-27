-- Conciliación bancaria › Cobros de tiendas (26 dic 2026, pedido de María José para Carmen Delgado; se usa a diario desde el 28 dic).
-- Cada entrada del banco de las cuentas de las tiendas se cruza con su comprobante y con los pedidos que cobró. Nada de lo que ya estaba conciliado cambia.
--   cob_lineas        qué se hizo con cada línea del banco: conciliada, por revisar u otro ingreso.
--   cob_comprobantes  los comprobantes (cierres de repartidores, repartos, asesores y Servientrega) con lo que la IA leyó de ellos.
--   cob_pedidos       qué pedidos cobró cada línea. Un pedido se acredita una sola vez.
--   conc_fuentes_cobro (Yappy, MiPOS y Servientrega) suma los datos que faltaban y a qué línea del banco pertenece cada cobro.
-- Se puede correr de nuevo sin efecto. Reversa: supabase/rollbacks/1230_rollback.sql.

alter table conc_fuentes_cobro add column if not exists hora text;
alter table conc_fuentes_cobro add column if not exists ultimos4 text;
alter table conc_fuentes_cobro add column if not exists comentario text;
alter table conc_fuentes_cobro add column if not exists enlace text;
alter table conc_fuentes_cobro add column if not exists informe text;
alter table conc_fuentes_cobro add column if not exists informe_fecha date;
-- La guía que ya venía en un informe anterior: el n.º del informe que la repitió.
alter table conc_fuentes_cobro add column if not exists repetida_en text;
alter table conc_fuentes_cobro add column if not exists linea_id uuid references conc_lineas(id) on delete set null;
-- Yappy y MiPOS: por qué la transacción sigue sin pedido.
alter table conc_fuentes_cobro add column if not exists cruce_motivo text;
create index if not exists conc_fuentes_cobro_linea on conc_fuentes_cobro (linea_id) where linea_id is not null;

create table if not exists cob_lineas (
  linea_id uuid primary key references conc_lineas(id) on delete cascade,
  estado text not null check (estado in ('conciliado', 'por_revisar', 'otro_ingreso')),
  metodo text,
  motivo text not null default '' check (length(motivo) <= 600),
  avisos text[] not null default '{}',
  tienda text,
  -- Lo que se aceptó de diferencia entre lo que entró y lo que valen los pedidos.
  ajuste numeric(14, 2),
  tipo_ingreso text,
  -- Lo que se cruzaría si se acepta la diferencia: {"cobros": […], "comprobantes": […], "pedidos": […]}.
  propuesta jsonb,
  -- Desconciliada a mano: no se vuelve a cruzar sola.
  no_cruzar boolean not null default false,
  -- Los pedidos que siguen «Pagado» en Shopify después de desconciliar la línea: allá no se puede quitar.
  siguen_pagados text[] not null default '{}',
  -- La conciliación venía en el Excel de administración.
  del_excel boolean not null default false,
  por uuid,
  por_nombre text,
  actualizado_en timestamptz not null default now()
);
create index if not exists cob_lineas_estado on cob_lineas (estado);

create table if not exists cob_comprobantes (
  id uuid primary key default gen_random_uuid(),
  origen text not null check (origen in ('cierre', 'reparto', 'asesor', 'servientrega')),
  clave text not null unique,
  orden_id uuid references ven_ordenes(id) on delete cascade,
  cierre_id uuid references despacho_cierres(id) on delete cascade,
  lote text,
  tienda text,
  -- Dónde está el archivo: {"tipo": "archivo", "ref": …} (nuestro o de Monday) o {"tipo": "url", "url": …}.
  fuente jsonb not null,
  esperado numeric(14, 2),
  lectura jsonb,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'leido', 'error')),
  error text,
  intentos integer not null default 0,
  linea_id uuid references conc_lineas(id) on delete set null,
  creado_en timestamptz not null default now(),
  leido_en timestamptz
);
create index if not exists cob_comprobantes_estado on cob_comprobantes (estado, creado_en);
create index if not exists cob_comprobantes_orden on cob_comprobantes (orden_id);
create index if not exists cob_comprobantes_linea on cob_comprobantes (linea_id) where linea_id is not null;

create table if not exists cob_pedidos (
  orden_id uuid primary key references ven_ordenes(id) on delete cascade,
  linea_id uuid not null references conc_lineas(id) on delete cascade,
  cobro_id uuid references conc_fuentes_cobro(id) on delete set null,
  comprobante_id uuid references cob_comprobantes(id) on delete set null,
  numero text not null,
  unidad_id uuid not null references fin_unidades(id),
  esperado numeric(14, 2) not null default 0,
  cobrado numeric(14, 2) not null default 0,
  -- Por qué, si se puso a mano.
  motivo text,
  -- Cuándo se empezó a acreditar (antes de tocar Shopify), cuándo quedó «acreditado» y cuándo lo pasó Carmen a «Pagado».
  acreditando_en timestamptz,
  acreditado_en timestamptz,
  acreditado_error text,
  pagado_en timestamptz,
  pagado_por_nombre text,
  por_nombre text,
  creado_en timestamptz not null default now()
);
create index if not exists cob_pedidos_linea on cob_pedidos (linea_id);
create index if not exists cob_pedidos_sin_acreditar on cob_pedidos (creado_en) where acreditado_en is null;
create index if not exists cob_pedidos_sin_pagar on cob_pedidos (creado_en) where pagado_en is null;

alter table cob_lineas enable row level security;
alter table cob_comprobantes enable row level security;
alter table cob_pedidos enable row level security;
select espacio_proteger('cob_lineas');
select espacio_proteger('cob_comprobantes');
select espacio_proteger('cob_pedidos');

-- ── Guardar de una vez ──────────────────────────────────────────────────────
-- Cada función guarda todo o nada, y antes bloquea la línea del banco: si otra persona la concilió mientras tanto, no la toca.

-- ¿Se puede conciliar esta línea? Bloquea la fila hasta que termine lo que la llamó. `p_auto`: el cruce, que además respeta lo que se desconcilió a mano.
create or replace function cob_linea_libre(p_linea uuid, p_auto boolean) returns boolean
language plpgsql as $$
declare
  v_estado text;
  v_cob cob_lineas%rowtype;
begin
  select estado into v_estado from conc_lineas where id = p_linea for update;
  if not found or v_estado = 'ignorada' then return false; end if;
  select * into v_cob from cob_lineas where linea_id = p_linea;
  if found and (v_cob.estado <> 'por_revisar' or (p_auto and v_cob.no_cruzar)) then return false; end if;
  -- Lo que se cerró en la pestaña Conciliación no se toca; solo lo que ella había cruzado sola contra un cobro.
  if v_estado = 'conciliada' and not exists (select 1 from conc_pares where linea_id = p_linea and estado = 'confirmado' and clase = 'cobro' and auto) then return false; end if;
  return true;
end;
$$;

-- El dinero de una tienda que entró en la cuenta de otra. Se calcula de los pedidos de la línea, así que se puede llamar cada vez que cambian.
-- `p_propias`: las tiendas dueñas de esa cuenta. `p_deudor`: quién lo debe, si ya se sabe; si no, queda el aviso para elegirlo. `p_nombres`: {id: cómo se llama la tienda en la pantalla}.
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

-- Los pedidos que cobró una línea. Un pedido o un cobro que ya es de otra línea detiene todo.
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

-- Deja una línea conciliada (o como otro ingreso) con sus cobros, comprobantes, pedidos y la deuda entre tiendas. false: ya no estaba libre.
create or replace function cob_guardar_linea(p_linea uuid, p_datos jsonb, p_auto boolean) returns boolean
language plpgsql as $$
declare
  v_cobros uuid[] := array(select jsonb_array_elements_text(coalesce(p_datos -> 'cobros', '[]'))::uuid);
  v_comprobantes uuid[] := array(select jsonb_array_elements_text(coalesce(p_datos -> 'comprobantes', '[]'))::uuid);
  v_por uuid := (p_datos ->> 'por')::uuid;
  v_nombre text := p_datos ->> 'por_nombre';
  n integer;
begin
  if not cob_linea_libre(p_linea, p_auto) then return false; end if;
  insert into cob_lineas (linea_id, estado, metodo, motivo, avisos, tienda, ajuste, tipo_ingreso, por, por_nombre)
  values (p_linea, p_datos ->> 'estado', p_datos ->> 'metodo', left(p_datos ->> 'motivo', 600), array(select jsonb_array_elements_text(coalesce(p_datos -> 'avisos', '[]'))), p_datos ->> 'tienda', (p_datos ->> 'ajuste')::numeric, p_datos ->> 'tipo_ingreso', v_por, v_nombre)
  on conflict (linea_id) do update set estado = excluded.estado, metodo = excluded.metodo, motivo = excluded.motivo, avisos = excluded.avisos, tienda = excluded.tienda, ajuste = excluded.ajuste,
    tipo_ingreso = excluded.tipo_ingreso, propuesta = null, no_cruzar = false, por = excluded.por, por_nombre = excluded.por_nombre, actualizado_en = now();
  update conc_fuentes_cobro set linea_id = p_linea where id = any (v_cobros) and linea_id is null;
  get diagnostics n = row_count;
  if n <> cardinality(v_cobros) then raise exception 'COBROS: una de esas transacciones ya se usó'; end if;
  update cob_comprobantes set linea_id = p_linea where id = any (v_comprobantes) and linea_id is null;
  get diagnostics n = row_count;
  if p_auto and n <> cardinality(v_comprobantes) then raise exception 'COBROS: el comprobante ya se usó'; end if;
  perform cob_poner_pedidos(p_linea, coalesce(p_datos -> 'pedidos', '[]'), p_datos ->> 'motivo_pedido', v_nombre);
  perform cob_deuda_de_linea(p_linea, array(select jsonb_array_elements_text(coalesce(p_datos -> 'propias', '[]'))::uuid), (p_datos ->> 'deudor')::uuid, p_datos -> 'nombres', v_por, v_nombre);
  delete from conc_pares where linea_id = p_linea and estado = 'sugerido';
  update conc_lineas set estado = 'conciliada', conciliada_en = now(), conciliada_por = v_por, actualizado_en = now() where id = p_linea;
  return true;
end;
$$;

-- Suma pedidos a una línea que ya está conciliada (una transacción de Yappy o MiPOS que no tenía el suyo). false: la línea ya no está conciliada.
create or replace function cob_agregar_pedidos(p_linea uuid, p_datos jsonb) returns boolean
language plpgsql as $$
begin
  perform 1 from conc_lineas where id = p_linea for update;
  if not exists (select 1 from cob_lineas where linea_id = p_linea and estado = 'conciliado') then return false; end if;
  perform cob_poner_pedidos(p_linea, p_datos -> 'pedidos', p_datos ->> 'motivo_pedido', p_datos ->> 'por_nombre');
  perform cob_deuda_de_linea(p_linea, array(select jsonb_array_elements_text(coalesce(p_datos -> 'propias', '[]'))::uuid), (p_datos ->> 'deudor')::uuid, p_datos -> 'nombres', (p_datos ->> 'por')::uuid, p_datos ->> 'por_nombre');
  return true;
end;
$$;

-- Lo que el cruce no pudo conciliar. Una línea que alguien concilió o desconcilió mientras corría se queda como la dejó. Devuelve cuántas anotó.
create or replace function cob_anotar_por_revisar(p_lineas jsonb) returns integer
language plpgsql as $$
declare
  x jsonb;
  n integer := 0;
begin
  for x in select value from jsonb_array_elements(p_lineas) order by value ->> 'linea_id' loop
    continue when not cob_linea_libre((x ->> 'linea_id')::uuid, true);
    insert into cob_lineas (linea_id, estado, metodo, motivo, avisos, tienda, propuesta)
    values ((x ->> 'linea_id')::uuid, 'por_revisar', x ->> 'metodo', left(x ->> 'motivo', 600), array(select jsonb_array_elements_text(x -> 'avisos')), x ->> 'tienda', nullif(x -> 'propuesta', 'null'))
    on conflict (linea_id) do update set metodo = excluded.metodo, motivo = excluded.motivo, avisos = excluded.avisos, tienda = excluded.tienda, propuesta = excluded.propuesta, actualizado_en = now();
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- Por qué una transacción sigue sin pedido, salvo que alguien se lo haya puesto mientras tanto.
create or replace function cob_anotar_sueltos(p_sueltos jsonb) returns void
language sql as $$
  update conc_fuentes_cobro c set cruce_motivo = left(x ->> 'motivo', 300)
  from jsonb_array_elements(p_sueltos) x
  where c.id = (x ->> 'cobro_id')::uuid and not exists (select 1 from cob_pedidos p where p.cobro_id = c.id);
$$;

-- El último paso de desconciliar, cuando sus pedidos ya volvieron a «no acreditado»: suelta todo y deja la línea por revisar.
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

-- La cuenta de ahorros de BAC donde cae la liquidación de MiPOS, si todavía no existe. En producción ya está, como «BAC · Oceans · Punto de venta».
insert into fin_cuentas (nombre, clase, entidad_id)
select 'BAC OCEANS MIPOS', 'banco', (select entidad_id from fin_cuentas where nombre ilike '%BAC%OCEANS%' and nombre not ilike '%TDC%' order by nombre limit 1)
where not exists (select 1 from fin_cuentas where clase <> 'tarjeta' and (nombre ilike '%MIPOS%' or nombre ilike '%PUNTO DE VENTA%'));

-- El permiso: quien concilia las tiendas y, con su mismo nivel, quien ya abre Conciliación bancaria.
insert into permisos_rol (rol_id, modulo, solo_lectura)
select r.id, 'cobros-tiendas', false from roles r
where r.nombre = 'Conciliación de tiendas' and not exists (select 1 from permisos_rol p where p.rol_id = r.id and p.modulo = 'cobros-tiendas');
insert into permisos_rol (rol_id, modulo, solo_lectura)
select b.rol_id, 'cobros-tiendas', b.solo_lectura from permisos_rol b
where b.modulo = 'conciliacion-bancaria' and not exists (select 1 from permisos_rol p where p.rol_id = b.rol_id and p.modulo = 'cobros-tiendas');
insert into permisos_persona (perfil_id, modulo, nivel)
select b.perfil_id, 'cobros-tiendas', b.nivel from permisos_persona b
where b.modulo = 'conciliacion-bancaria' and not exists (select 1 from permisos_persona p where p.perfil_id = b.perfil_id and p.modulo = 'cobros-tiendas');

notify pgrst, 'reload schema';

-- Revisión: las seis filas deben decir «sí».
select 'líneas de cobros' as que, case when to_regclass('public.cob_lineas') is not null then 'sí' else 'NO' end as quedo
union all select 'comprobantes', case when to_regclass('public.cob_comprobantes') is not null then 'sí' else 'NO' end
union all select 'pedidos de cada línea', case when to_regclass('public.cob_pedidos') is not null then 'sí' else 'NO' end
union all select 'funciones para guardar', case when (select count(*) from pg_proc where proname in ('cob_guardar_linea', 'cob_agregar_pedidos', 'cob_anotar_por_revisar', 'cob_desconciliar')) = 4 then 'sí' else 'NO' end
union all select 'una sola cuenta de MiPOS', case when (select count(*) from fin_cuentas where clase <> 'tarjeta' and (nombre ilike '%MIPOS%' or nombre ilike '%PUNTO DE VENTA%')) = 1 then 'sí' else 'NO' end
union all select 'permiso del rol Conciliación de tiendas', case when exists (select 1 from permisos_rol p join roles r on r.id = p.rol_id where r.nombre = 'Conciliación de tiendas' and p.modulo = 'cobros-tiendas') then 'sí' else 'NO' end;
