-- Reversa de 0996 (financiamientos por país y cuentas entre países). Borra los préstamos entre países que el sistema creó
-- al registrar pagos de financiamientos y lo importado de los estados de cuenta; los financiamientos de ClickUp quedan.

delete from fin_grupo_movimientos where vinculo_de is not null;
delete from fin_grupo_movimientos where origen = 'excel';

alter table fin_grupo_movimientos drop constraint if exists fin_grupo_movimientos_origen_check;
alter table fin_grupo_movimientos add constraint fin_grupo_movimientos_origen_check check (origen in ('manual', 'clickup', 'libro', 'sistema'));

drop index if exists fin_grupo_mov_financiamiento;
drop index if exists fin_grupo_mov_vinculo;
alter table fin_grupo_movimientos drop column if exists vinculo_de;
alter table fin_grupo_movimientos drop column if exists segmento;
alter table fin_grupo_movimientos drop column if exists pais_paga;
alter table fin_grupo_movimientos drop column if exists pais_financiado;
alter table fin_grupo_movimientos drop column if exists financiamiento;

drop index if exists fin_grupo_partes_pais;
alter table fin_grupo_partes drop column if exists pais;

alter table fin_cartera drop column if exists pais;
alter table fin_cartera drop column if exists segmento;

notify pgrst, 'reload schema';
