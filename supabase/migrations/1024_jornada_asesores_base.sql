-- Jornada de asesores: los asesores y los horarios de arranque (14 dic 2026, pedido de Jhokser: «ya tenemos todos los asesores, sale en los permisos… empieza con esos horarios de base y luego se cambian»).
-- 1) Los asesores salen de los permisos: las personas activas con el rol «Asesora de tienda» y su tienda (la de «Tiendas › Solo estas» de su ficha, que se une a la tienda de Panamá por el nombre).
--    Quien no tenga rol de asesora pero esté en la lista de abajo (Amarilis, Paola…) se busca por su primer nombre (sin mirar tildes) y se pone en la tienda indicada.
-- 2) Los horarios de arranque, en hora de Venezuela como los pasó el equipo (entrada, salida y almuerzo o cena en minutos desde la medianoche), se ponen por primer nombre. Son aproximados:
--    se corrigen en «Horarios y reglas». Nuvo rota cada lunes: Amarilis empieza esta semana (lunes 14 dic) de 7 a 3 y Paola de 2 a 9; la semana siguiente se invierten.
--    Una asesora que sale en permisos pero no está en la lista queda en la jornada sin horario (todo libre) hasta que se le escriba. Falta el coordinador logístico de Nuvo: se agrega en la pantalla.
-- Se puede correr más de una vez: no pisa lo que ya se cambió en la pantalla. Reversa: supabase/rollbacks/1024_rollback.sql

create temp table _jornada_base (nombre text, tienda text, ciclos smallint);
insert into _jornada_base values
    ('Jesús', 'Oferfy', 1),
    ('Zabdiel', 'Oferfy', 1),
    ('María', 'Oferfy', 1),
    ('Luz', 'Oferfy', 1),
    ('Susana', 'Kenku', 1),
    ('Yoneirys', 'Kenku', 1),
    ('Rafael', 'Kenku', 1),
    ('Amarilis', 'Nuvo', 2),
    ('Paola', 'Nuvo', 2);

-- Las asesoras de los permisos, con su tienda de Panamá.
create temp table _jornada_asesoras as
select p.id as usuario_id, p.nombre as perfil,
       (select t.id from tiendas t
          join paises pa on pa.id = t.pais_id and pa.codigo = 'PA'
          join fin_unidades u on upper(u.nombre) like upper(t.nombre) || '%' and u.nombre not ilike '%costa%'
         where u.id = any (p.tiendas_permitidas) order by t.orden limit 1) as tienda_id
from perfiles p join roles r on r.id = p.rol_id
where p.activo and r.nombre = 'Asesora de tienda' and p.tiendas_permitidas is not null;

-- Cada nombre de la lista con su persona: primero entre las asesoras de los permisos y, si no, entre todas las personas activas.
create temp table _jornada_coincide as
select b.nombre as buscado, b.ciclos, coalesce(a.usuario_id, n.id) as usuario_id, coalesce(a.perfil, n.nombre) as perfil,
       coalesce(a.tienda_id, tb.id) as tienda_id, a.usuario_id is not null as por_permisos
from _jornada_base b
left join lateral (
  select x.* from _jornada_asesoras x
  where translate(lower(split_part(x.perfil, ' ', 1)), 'áéíóú', 'aeiou') = translate(lower(b.nombre), 'áéíóú', 'aeiou') order by x.perfil limit 1
) a on true
left join lateral (
  select y.id, y.nombre from perfiles y
  where a.usuario_id is null and y.activo and translate(lower(split_part(y.nombre, ' ', 1)), 'áéíóú', 'aeiou') = translate(lower(b.nombre), 'áéíóú', 'aeiou')
  order by (y.tiendas_permitidas is not null) desc, y.nombre limit 1
) n on true
left join tiendas tb on tb.nombre = b.tienda and tb.pais_id = (select id from paises where codigo = 'PA');

insert into jornada_asesores (usuario_id, tienda_id, ciclos, ancla)
select usuario_id, tienda_id, ciclos, case when ciclos = 2 then date '2026-12-14' end
from _jornada_coincide where usuario_id is not null and tienda_id is not null
on conflict (usuario_id) do nothing;

insert into jornada_asesores (usuario_id, tienda_id)
select a.usuario_id, a.tienda_id from _jornada_asesoras a
where a.tienda_id is not null and not exists (select 1 from _jornada_coincide c where c.usuario_id = a.usuario_id)
on conflict (usuario_id) do nothing;

create temp table _jornada_horas (nombre text, ciclo smallint, dia smallint, entra smallint, sale smallint, almuerzo smallint);
insert into _jornada_horas values
    ('Jesús', 0, 0, 480, 1080, 750),
    ('Jesús', 0, 1, 480, 1080, 750),
    ('Jesús', 0, 2, 480, 1080, 750),
    ('Jesús', 0, 3, 480, 1080, 750),
    ('Jesús', 0, 4, 480, 1080, 750),
    ('Jesús', 0, 5, null, null, null),
    ('Jesús', 0, 6, 480, 1080, 750),
    ('Zabdiel', 0, 0, 480, 1080, 780),
    ('Zabdiel', 0, 1, 480, 1080, 780),
    ('Zabdiel', 0, 2, 480, 1080, 780),
    ('Zabdiel', 0, 3, null, null, null),
    ('Zabdiel', 0, 4, 480, 1080, 780),
    ('Zabdiel', 0, 5, 480, 1080, 780),
    ('Zabdiel', 0, 6, 840, 1260, 1050),
    ('María', 0, 0, 480, 1080, 810),
    ('María', 0, 1, 480, 1080, 810),
    ('María', 0, 2, 480, 1080, 810),
    ('María', 0, 3, 480, 1080, 750),
    ('María', 0, 4, 480, 1080, 810),
    ('María', 0, 5, 480, 1080, 810),
    ('María', 0, 6, null, null, null),
    ('Luz', 0, 0, 840, 1260, 1050),
    ('Luz', 0, 1, null, null, null),
    ('Luz', 0, 2, 480, 1080, 870),
    ('Luz', 0, 3, 480, 1080, 810),
    ('Luz', 0, 4, 480, 1080, 870),
    ('Luz', 0, 5, 480, 1080, 870),
    ('Luz', 0, 6, 840, 1260, 1050),
    ('Susana', 0, 0, 480, 1080, 750),
    ('Susana', 0, 1, 480, 1080, 750),
    ('Susana', 0, 2, 480, 1080, 750),
    ('Susana', 0, 3, 480, 1080, 750),
    ('Susana', 0, 4, 480, 1080, 750),
    ('Susana', 0, 5, null, null, null),
    ('Susana', 0, 6, 480, 1080, 750),
    ('Yoneirys', 0, 0, 480, 1080, 810),
    ('Yoneirys', 0, 1, 480, 1080, 810),
    ('Yoneirys', 0, 2, 480, 1080, 810),
    ('Yoneirys', 0, 3, 480, 1080, 810),
    ('Yoneirys', 0, 4, 480, 1080, 810),
    ('Yoneirys', 0, 5, 480, 1080, 810),
    ('Yoneirys', 0, 6, null, null, null),
    ('Rafael', 0, 0, 480, 1080, 870),
    ('Rafael', 0, 1, 480, 1080, 870),
    ('Rafael', 0, 2, null, null, null),
    ('Rafael', 0, 3, 480, 1080, 870),
    ('Rafael', 0, 4, 480, 1080, 870),
    ('Rafael', 0, 5, 480, 1080, 870),
    ('Rafael', 0, 6, 480, 1080, 870),
    ('Amarilis', 0, 0, 420, 900, 660),
    ('Amarilis', 0, 1, 420, 900, 660),
    ('Amarilis', 0, 2, 420, 900, 660),
    ('Amarilis', 0, 3, 420, 900, 660),
    ('Amarilis', 0, 4, 420, 900, 660),
    ('Amarilis', 0, 5, 420, 900, 660),
    ('Amarilis', 0, 6, null, null, null),
    ('Amarilis', 1, 0, 840, 1260, 1080),
    ('Amarilis', 1, 1, 840, 1260, 1080),
    ('Amarilis', 1, 2, 840, 1260, 1080),
    ('Amarilis', 1, 3, 840, 1260, 1080),
    ('Amarilis', 1, 4, 840, 1260, 1080),
    ('Amarilis', 1, 5, 840, 1260, 1080),
    ('Amarilis', 1, 6, null, null, null),
    ('Paola', 0, 0, 840, 1260, 1080),
    ('Paola', 0, 1, 840, 1260, 1080),
    ('Paola', 0, 2, 840, 1260, 1080),
    ('Paola', 0, 3, 840, 1260, 1080),
    ('Paola', 0, 4, 840, 1260, 1080),
    ('Paola', 0, 5, 840, 1260, 1080),
    ('Paola', 0, 6, null, null, null),
    ('Paola', 1, 0, 420, 900, 660),
    ('Paola', 1, 1, 420, 900, 660),
    ('Paola', 1, 2, 420, 900, 660),
    ('Paola', 1, 3, 420, 900, 660),
    ('Paola', 1, 4, 420, 900, 660),
    ('Paola', 1, 5, 420, 900, 660),
    ('Paola', 1, 6, null, null, null);

insert into jornada_horarios (usuario_id, ciclo, dia, entra, sale, almuerzo)
select c.usuario_id, h.ciclo, h.dia, h.entra, h.sale, h.almuerzo
from _jornada_horas h join _jornada_coincide c on c.buscado = h.nombre
where c.usuario_id is not null and c.tienda_id is not null
on conflict (usuario_id, ciclo, dia) do nothing;

notify pgrst, 'reload schema';

-- Revisión: cada nombre de la lista con la persona que se encontró y cada asesora de los permisos. «SIN ENCONTRAR» o «sin horario» se arregla en la pantalla (Horarios y reglas).
select * from (
  select c.buscado as lista, coalesce(c.perfil, 'SIN ENCONTRAR') as persona, coalesce((select nombre from tiendas where id = c.tienda_id), '—') as tienda,
         case when c.usuario_id is null then 'no está en el sistema' when c.por_permisos then 'por permisos' else 'por nombre' end as como,
         (select count(*) from jornada_horarios jh where jh.usuario_id = c.usuario_id) as dias_cargados
  from _jornada_coincide c
  union all
  select 'sin horario en la lista', a.perfil, coalesce((select nombre from tiendas where id = a.tienda_id), 'SIN TIENDA'), 'por permisos',
         (select count(*) from jornada_horarios jh where jh.usuario_id = a.usuario_id)
  from _jornada_asesoras a where not exists (select 1 from _jornada_coincide c where c.usuario_id = a.usuario_id)
) r order by tienda, lista;

drop table _jornada_horas;
drop table _jornada_coincide;
drop table _jornada_asesoras;
drop table _jornada_base;
