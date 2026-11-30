-- Rol «Asesora de tienda» (30 nov 2026, pedido de Hernán: las asesoras de Kenku entran al sistema y solo trabajan en Pedidos de tienda de Kenku; no ven ni
-- modifican nada más). Un solo módulo: Pedidos de tienda, con edición (la ficha, su chat, la gestión del manual ATC, «Editar dirección» y «Programados»).
-- Sin Confirmación, Dashboard, Logística, Asesores, Despacho ni nada de Proveeduría, Compras o Finanzas. La tienda se elige en la ficha de cada persona
-- › «Tiendas» › «Solo estas» (Kenku): sin eso vería todas. Con tiendas limitadas no ve costos ni margen.
-- Se puede correr de nuevo sin efecto. Reversa: supabase/rollbacks/0377_rollback.sql
insert into roles (nombre, descripcion)
values ('Asesora de tienda', 'Asesora de atención al cliente de una tienda (Kenku, Oferfy, Nuvo): solo Pedidos de tienda de su tienda. Marcar su tienda en la ficha › Tiendas › «Solo estas».')
on conflict (nombre) do nothing;

insert into permisos_rol (rol_id, modulo, solo_lectura)
select r.id, 'tienda-pedidos', false
from roles r
where r.nombre = 'Asesora de tienda'
on conflict (rol_id, modulo) do nothing;

notify pgrst, 'reload schema';

-- Revisión: debe salir una fila, «tienda-pedidos · edición».
select r.nombre as rol, pr.modulo, case when pr.solo_lectura then 'solo ver' else 'edición' end as nivel
from roles r join permisos_rol pr on pr.rol_id = r.id
where r.nombre = 'Asesora de tienda';
