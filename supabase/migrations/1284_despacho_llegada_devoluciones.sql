-- Envíos Delivery › Devoluciones: orden de llegada (2 ene 2027, pedido de Jhokser). Cada fila de `mon_despachos` guarda cuándo la vio el sistema por primera vez. La lectura de Monday
-- no la toca (no está en lo que escribe), así que se queda con el momento en que la fila entró. Las filas que ya existen quedan con la hora de esta migración, todas iguales, y se
-- ordenan entre ellas por el id de Monday (ver `src/lib/despacho/orden-llegada.ts`). Sin esta migración, Devoluciones carga igual, ordenada por id.
alter table mon_despachos add column if not exists llegada_en timestamptz not null default now();
comment on column mon_despachos.llegada_en is 'Cuándo el sistema vio por primera vez esta fila. Devoluciones se ordena por esto (orden de llegada).';
