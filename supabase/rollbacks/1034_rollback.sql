-- Reversa de 1034_facturas_varios_correos.sql: vuelve a un correo por persona. Si alguien tiene más de uno, se queda con el
-- que conectó primero y los demás se desconectan (las facturas ya leídas se quedan).

delete from fac_gmail g
using fac_gmail o
where g.usuario_id = o.usuario_id and (g.conectado_en, g.id) > (o.conectado_en, o.id);

drop index if exists fac_gmail_correo;
drop index if exists fac_gmail_usuario;
alter table fac_gmail drop constraint if exists fac_gmail_pkey;
alter table fac_gmail add constraint fac_gmail_pkey primary key (usuario_id);
alter table fac_gmail drop column if exists id;

notify pgrst, 'reload schema';
