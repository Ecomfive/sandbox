-- 1007 · Compras › «Quién paga»: Finanzas por país (pedido de Francis, 9 dic 2026).
-- Reversa: supabase/rollbacks/1007_rollback.sql. Se puede correr dos veces. Necesita la 1005.
--
-- Las opciones pasan a ser las tres personas de Finanzas: PA (María José), MX (Andreina) y CR (Yanixia). Se quitan «Deuda de otro país», «Tarjeta»,
-- «Financiamiento» y «Otro» (el 9 dic ninguna compra las usaba). Lo que estuviera en «finanzas» pasa a «finanzas_pa» (era María José); lo que tuviera
-- una de las opciones quitadas queda sin asignar.

alter table wms_compras drop constraint if exists wms_compras_pago1_quien_check;
alter table wms_compras drop constraint if exists wms_compras_pago2_quien_check;

update wms_compras set pago1_quien = 'finanzas_pa' where pago1_quien = 'finanzas';
update wms_compras set pago2_quien = 'finanzas_pa' where pago2_quien = 'finanzas';
update wms_compras set pago1_quien = null where pago1_quien is not null and pago1_quien not in ('finanzas_pa', 'finanzas_mx', 'finanzas_cr');
update wms_compras set pago2_quien = null where pago2_quien is not null and pago2_quien not in ('finanzas_pa', 'finanzas_mx', 'finanzas_cr');

alter table wms_compras add constraint wms_compras_pago1_quien_check
  check (pago1_quien is null or pago1_quien in ('finanzas_pa', 'finanzas_mx', 'finanzas_cr'));
alter table wms_compras add constraint wms_compras_pago2_quien_check
  check (pago2_quien is null or pago2_quien in ('finanzas_pa', 'finanzas_mx', 'finanzas_cr'));

drop index if exists wms_compras_pago1_finanzas;
drop index if exists wms_compras_pago2_finanzas;
create index if not exists wms_compras_pago1_quien on wms_compras (pago1_quien) where pago1_quien is not null;
create index if not exists wms_compras_pago2_quien on wms_compras (pago2_quien) where pago2_quien is not null;

notify pgrst, 'reload schema';

-- Revisión: debe decir «quedó» (las dos reglas nuevas y ninguna compra con un valor viejo).
select case
  when (select count(*) from pg_constraint where conname in ('wms_compras_pago1_quien_check', 'wms_compras_pago2_quien_check') and pg_get_constraintdef(oid) like '%finanzas_mx%') = 2
   and not exists (select 1 from wms_compras where pago1_quien not in ('finanzas_pa', 'finanzas_mx', 'finanzas_cr') or pago2_quien not in ('finanzas_pa', 'finanzas_mx', 'finanzas_cr'))
  then 'quedó: «Quién paga» ahora es Finanzas PA (María José), MX (Andreina) o CR (Yanixia)'
  else 'NO quedó: revisar'
end as resultado;
