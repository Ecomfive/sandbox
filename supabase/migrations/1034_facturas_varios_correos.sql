-- Facturas del equipo: más de un correo por persona (16 dic 2026, pedido de Hernán).
--
-- Hasta la 1033 cada persona tenía UN Gmail conectado (`fac_gmail` con la persona como llave). Desde aquí cada conexión
-- tiene su propio `id`: una persona puede conectar varios buzones @ecomfive.io (el suyo y, por ejemplo, uno de compras),
-- y cada buzón se conecta una sola vez en todo el sistema (si ya lo conectó otra persona, no se repite).
-- Lo ya conectado sigue igual: la fila existente recibe su `id`. Se puede correr dos veces.

alter table fac_gmail add column if not exists id uuid not null default gen_random_uuid();

alter table fac_gmail drop constraint if exists fac_gmail_pkey;
alter table fac_gmail add constraint fac_gmail_pkey primary key (id);

-- Un buzón, una conexión.
create unique index if not exists fac_gmail_correo on fac_gmail (lower(correo));
create index if not exists fac_gmail_usuario on fac_gmail (usuario_id, conectado_en);

comment on table fac_gmail is 'Facturas del equipo: cada Gmail conectado (una persona puede tener varios) y sus tokens OAuth cifrados (AES-GCM, FACTURAS_TOKEN_KEY).';

notify pgrst, 'reload schema';

-- Revisión: debe decir «quedó».
select
  case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'fac_gmail' and column_name = 'id')
        and exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'fac_gmail_correo')
        and (select a.attname from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
             where i.indrelid = 'public.fac_gmail'::regclass and i.indisprimary limit 1) = 'id'
       then 'quedó' else 'NO quedó' end as resultado,
  (select count(*) from fac_gmail) as correos_conectados;
