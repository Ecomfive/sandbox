-- 1008 · Finanzas: Droplatam aparte de Dropi México (pedido de Hernán, 9 dic 2026).
-- Reversa: supabase/rollbacks/1008_rollback.sql. Se puede correr dos veces.
--
-- `fin_sincronizar_dropi()` (0938/0991) juntaba cada mes, por país, los pedidos, la ganancia de la cartera y los retiros
-- de todas las plataformas: en México, lo de Droplatam (migración 1004) entraba en la fila de Dropi. Ahora
-- `fin_dropi_mensual` lleva la plataforma («dropi» o «droplatam»), una fila por mes, país y plataforma, y la clave de
-- origen de Droplatam es «droplatam|MX|AAAA-MM». Las filas de Dropi conservan su clave «dropi|…».
-- Las pantallas que leen esta tabla (Hoy, Tiendas y proveeduría, Ventas por tienda) solo suman dólares, así que México
-- (en pesos) no cambia en ellas. Las filas de México se borran y se vuelven a armar en el acto, para que ninguna se
-- quede con lo de Droplatam mezclado.

alter table fin_dropi_mensual add column if not exists plataforma text not null default 'dropi';

do $$
begin
  alter table fin_dropi_mensual add constraint fin_dropi_mensual_plataforma_check check (plataforma in ('dropi', 'droplatam'));
exception when duplicate_object then null;
end $$;

-- Una fila por mes, país y plataforma.
alter table fin_dropi_mensual drop constraint if exists fin_dropi_mensual_pkey;
alter table fin_dropi_mensual add constraint fin_dropi_mensual_pkey primary key (periodo, pais_id, plataforma);

create or replace function fin_sincronizar_dropi()
returns table (meses integer, paises integer, documentos integer)
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_meses integer := 0;
  v_paises integer := 0;
  v_docs integer := 0;
  p record;
  v_saldo numeric(14, 2);
  v_unidad uuid;
begin
  with pl as (
    -- Droplatam (Dropi México con otra marca) va aparte; lo demás, como antes, es Dropi.
    select id, case when nombre = 'Droplatam' then 'droplatam' else 'dropi' end as plataforma from plataformas
  ), o as (
    select date_trunc('month', x.fecha)::date as periodo, x.pais_id, coalesce(pl.plataforma, 'dropi') as plataforma,
           count(*) as pedidos,
           count(*) filter (where upper(x.estado) = 'ENTREGADO') as entregados,
           coalesce(sum(x.monto) filter (where upper(x.estado) = 'ENTREGADO'), 0) as ventas
    from ordenes x left join pl on pl.id = x.plataforma_id group by 1, 2, 3
  ), g as (
    select date_trunc('month', c.fecha)::date as periodo, c.pais_id, coalesce(pl.plataforma, 'dropi') as plataforma, coalesce(sum(c.monto), 0) as ganancias
    from historial_cartera c left join pl on pl.id = c.plataforma_id
    where fin_dropi_es_ganancia(c.tipo, c.descripcion) and c.monto > 0 group by 1, 2, 3
  ), r as (
    select date_trunc('month', x.fecha)::date as periodo, x.pais_id, coalesce(pl.plataforma, 'dropi') as plataforma, coalesce(sum(x.monto), 0) as retiros
    from retiros x left join pl on pl.id = x.plataforma_id where x.estado_dropi = 'aprobado' group by 1, 2, 3
  ), todo as (
    select coalesce(o.periodo, g.periodo, r.periodo) as periodo, coalesce(o.pais_id, g.pais_id, r.pais_id) as pais_id,
           coalesce(o.plataforma, g.plataforma, r.plataforma) as plataforma,
           coalesce(o.pedidos, 0) as pedidos, coalesce(o.entregados, 0) as entregados, coalesce(o.ventas, 0) as ventas,
           coalesce(g.ganancias, 0) as ganancias, coalesce(r.retiros, 0) as retiros
    from o full join g on g.periodo = o.periodo and g.pais_id = o.pais_id and g.plataforma = o.plataforma
           full join r on r.periodo = coalesce(o.periodo, g.periodo) and r.pais_id = coalesce(o.pais_id, g.pais_id) and r.plataforma = coalesce(o.plataforma, g.plataforma)
  ), ins as (
    insert into fin_dropi_mensual (periodo, pais_id, plataforma, moneda, pedidos, entregados, ventas_entregadas, ganancias, retiros, origen_clave, actualizado_en)
    select t.periodo, t.pais_id, t.plataforma, case pa.codigo when 'CR' then 'CRC' when 'MX' then 'MXN' else 'USD' end, t.pedidos, t.entregados, t.ventas, t.ganancias, t.retiros,
           t.plataforma || '|' || pa.codigo || '|' || to_char(t.periodo, 'YYYY-MM'), now()
    from todo t join paises pa on pa.id = t.pais_id
    where t.periodo is not null
    on conflict (origen_clave) do update set
      pedidos = excluded.pedidos, entregados = excluded.entregados, ventas_entregadas = excluded.ventas_entregadas,
      ganancias = excluded.ganancias, retiros = excluded.retiros, moneda = excluded.moneda, actualizado_en = now()
    returning 1
  )
  select count(*) into v_meses from ins;

  -- Por cobrar a Dropi en cada país (solo Dropi: Droplatam está en México, en pesos): el último saldo de billetera registrado o, si no hay, ganancias − retiros.
  -- Solo en dólares (la cartera es en USD): Costa Rica y México quedan en `fin_dropi_mensual`.
  select id into v_unidad from fin_unidades where nombre = 'CORPORATIVO' limit 1;
  for p in select pa.id, pa.codigo from paises pa where pa.codigo not in ('CR', 'MX') and exists (select 1 from fin_dropi_mensual m where m.pais_id = pa.id and m.plataforma = 'dropi') loop
    v_paises := v_paises + 1;
    select sw.monto into v_saldo from saldos_wallet sw
      join plataformas pl on pl.id = sw.plataforma_id
      where sw.pais_id = p.id and pl.nombre ilike 'dropi%' order by sw.fecha desc limit 1;
    if v_saldo is null then
      select coalesce(sum(ganancias), 0) - coalesce(sum(retiros), 0) into v_saldo from fin_dropi_mensual where pais_id = p.id and plataforma = 'dropi';
    end if;
    if v_saldo > 0 then
      insert into fin_cartera (clase, contraparte, unidad_id, documento, fecha, motivo, monto, origen, origen_clave)
      values ('cobrar', 'Dropi', v_unidad, 'Billetera Dropi ' || p.codigo, current_date, 'Saldo de la billetera de Dropi por retirar', v_saldo, 'dropi', 'dropi-wallet|' || p.codigo)
      on conflict (origen_clave) do update set monto = excluded.monto, fecha = excluded.fecha, actualizado_en = now()
        where fin_cartera.editado_a_mano = false;
      v_docs := v_docs + 1;
    else
      delete from fin_cartera c where c.origen_clave = 'dropi-wallet|' || p.codigo and c.editado_a_mano = false
        and not exists (select 1 from fin_cartera_abonos a where a.documento_id = c.id);
    end if;
    v_saldo := null;
  end loop;
  return query select v_meses, v_paises, v_docs;
end;
$$;

revoke all on function fin_sincronizar_dropi() from public, anon, authenticated;

delete from fin_dropi_mensual where pais_id = (select id from paises where codigo = 'MX');
select * from fin_sincronizar_dropi();

notify pgrst, 'reload schema';

-- Revisión: debe decir «quedó» (la columna existe y México tiene filas de Droplatam aparte).
select case
  when exists (select 1 from information_schema.columns where table_name = 'fin_dropi_mensual' and column_name = 'plataforma')
   and exists (select 1 from fin_dropi_mensual where plataforma = 'droplatam')
  then 'quedó: Droplatam va aparte de Dropi México en Finanzas (' || (select count(*) from fin_dropi_mensual where plataforma = 'droplatam') || ' meses de Droplatam)'
  else 'NO quedó: revisar'
end as resultado;
