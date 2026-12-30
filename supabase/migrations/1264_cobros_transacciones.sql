-- Cobros de tiendas (30 dic 2026, pedido de María José): desconciliar UNA transacción de Yappy o MiPOS, sin tocar las demás de su depósito.
-- Reversa: supabase/rollbacks/1264_rollback.sql.

-- La que una persona desconcilió no la vuelve a cruzar el sistema: la elige alguien.
alter table conc_fuentes_cobro add column if not exists no_cruzar boolean not null default false;

-- El último paso, cuando sus pedidos ya volvieron a «no acreditado». Todo o nada, con la línea del banco bloqueada.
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

-- Comprobación (dos filas en «sí»).
select 'no_cruzar en conc_fuentes_cobro' as que, case when exists (select 1 from information_schema.columns where table_name = 'conc_fuentes_cobro' and column_name = 'no_cruzar') then 'sí' else 'NO' end as listo
union all select 'cob_soltar_cobro', case when exists (select 1 from pg_proc where proname = 'cob_soltar_cobro') then 'sí' else 'NO' end;
