-- 1009 · Compras › Pagos asignados: un pago con su comprobante y las órdenes que cubre (pedido de Hernán, 9 dic 2026).
-- Reversa: supabase/rollbacks/1009_rollback.sql. Se puede correr dos veces.
--
-- Por lo general, en una sola transferencia se pagan varias órdenes. Ahora cada «Marcar pagado» guarda UN pago (el día, el
-- comprobante y una referencia opcional), y cada orden pagada apunta a ese pago. Así se ve qué órdenes se pagaron con el mismo
-- comprobante. El comprobante se puede subir al marcar o después. El archivo vive en el bucket privado «wms-compras», carpeta
-- «pagos-finanzas/<id del pago>/».

create table if not exists compras_pagos_comprobantes (
  id uuid primary key default gen_random_uuid(),
  dia date not null,
  referencia text check (referencia is null or char_length(referencia) <= 200),
  ruta text,
  nombre_archivo text,
  creado_por uuid,
  creado_por_nombre text,
  creado_en timestamptz not null default now()
);
alter table compras_pagos_comprobantes enable row level security;

alter table compras_pagos_finanzas add column if not exists comprobante_id uuid references compras_pagos_comprobantes(id) on delete set null;
create index if not exists compras_pagos_finanzas_comprobante on compras_pagos_finanzas (comprobante_id);

notify pgrst, 'reload schema';

-- Revisión: debe decir «quedó».
select case
  when to_regclass('public.compras_pagos_comprobantes') is not null
   and exists (select 1 from information_schema.columns where table_name = 'compras_pagos_finanzas' and column_name = 'comprobante_id')
  then 'quedó: los pagos de Finanzas guardan su comprobante y las órdenes que cubren'
  else 'NO quedó: revisa el error de arriba'
end as resultado;
