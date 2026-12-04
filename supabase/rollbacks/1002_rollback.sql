-- Reversa de 1002 (pagos de financiamientos por lote). Quita los pagos registrados como lote y sus abonos (y las cuentas
-- entre países que dejaron). Los préstamos entre países conservan el segmento «entre_paises».

delete from fin_grupo_movimientos where pago_id is not null;
drop index if exists fin_grupo_mov_pago;
alter table fin_grupo_movimientos drop column if exists pago_id;
drop table if exists fin_financiamiento_pagos;

notify pgrst, 'reload schema';
