-- Reversa de 1264_cobros_transacciones.sql. Lo que alguien desconcilió vuelve a cruzarse solo.
drop function if exists cob_soltar_cobro(uuid, jsonb);
alter table conc_fuentes_cobro drop column if exists no_cruzar;
