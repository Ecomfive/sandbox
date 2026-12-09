-- 1010 · Compras › «Quién paga»: Finanzas de más países y vuelven las demás formas de pago (pedido de Francis, 9 dic 2026).
-- Reversa: supabase/rollbacks/1010_rollback.sql. Se puede correr dos veces. Necesita la 1007.
--
-- Francis aclaró que las otras opciones se quedan. Quedan:
--   Finanzas PA (María José), MX (Andreina), CR (Yanixia), VE, NI y HN  → salen en Pagos asignados;
--   Pago deuda de otro país, Préstamo de otro país, Financiamiento, Tarjeta y Otro.
-- No cambia ningún valor guardado: solo amplía la regla.

alter table wms_compras drop constraint if exists wms_compras_pago1_quien_check;
alter table wms_compras drop constraint if exists wms_compras_pago2_quien_check;

alter table wms_compras add constraint wms_compras_pago1_quien_check
  check (pago1_quien is null or pago1_quien in ('finanzas_pa', 'finanzas_mx', 'finanzas_cr', 'finanzas_ve', 'finanzas_ni', 'finanzas_hn', 'deuda_pais', 'prestamo_pais', 'financiamiento', 'tarjeta', 'otro'));
alter table wms_compras add constraint wms_compras_pago2_quien_check
  check (pago2_quien is null or pago2_quien in ('finanzas_pa', 'finanzas_mx', 'finanzas_cr', 'finanzas_ve', 'finanzas_ni', 'finanzas_hn', 'deuda_pais', 'prestamo_pais', 'financiamiento', 'tarjeta', 'otro'));

notify pgrst, 'reload schema';

-- Revisión: debe decir «quedó».
select case
  when (select count(*) from pg_constraint where conname in ('wms_compras_pago1_quien_check', 'wms_compras_pago2_quien_check') and pg_get_constraintdef(oid) like '%prestamo_pais%' and pg_get_constraintdef(oid) like '%finanzas_hn%') = 2
  then 'quedó: «Quién paga» tiene Finanzas PA, MX, CR, VE, NI, HN, Pago deuda de otro país, Préstamo de otro país, Financiamiento, Tarjeta y Otro'
  else 'NO quedó: revisar'
end as resultado;
