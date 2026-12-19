-- Costa Rica (19 dic 2026, pedido de Hernán): el estado de los envíos de Drop tarda en llegar porque lo carga a mano cada transportadora. El sistema lo lee
-- directamente de la página de rastreo de la transportadora (Wyn, Moovin, Puerta a Puerta) con la extensión «Ecomfive · Dropi» en el Chrome de quien lo pide:
-- el botón de la ficha del pedido o la actualización automática de Logística. Aquí queda lo último leído de cada pedido y la cola de la automática.
-- Reversa: supabase/rollbacks/1047_rollback.sql

create table if not exists ven_rastreos (
  orden_id uuid primary key references ven_ordenes(id) on delete cascade,
  -- wyn | moovin | pap
  empresa text not null check (empresa in ('wyn', 'moovin', 'pap')),
  guia text not null,
  -- Lo que dice la transportadora, en palabras («En tránsito», «Entregado»…).
  estado text,
  -- entregado | devolucion | novedad | reparto | transito | creado
  situacion text,
  -- Los movimientos, del más viejo al más nuevo: [{ fecha, titulo, detalle }].
  eventos jsonb not null default '[]'::jsonb,
  leido_en timestamptz,
  leido_por uuid references perfiles(id) on delete set null,
  leido_por_nombre text,
  -- Cuando no se pudo leer (verificación, no encontrada, sin respuesta): cuántas veces seguidas, por qué y cuándo volver a intentar.
  fallos integer not null default 0,
  ultimo_error text,
  proximo_intento timestamptz,
  -- La actualización automática reparte los pedidos entre los Chrome que la tienen corriendo: quién lo tiene tomado y hasta cuándo.
  reservado_hasta timestamptz,
  reservado_por uuid references perfiles(id) on delete set null,
  actualizado_en timestamptz not null default now()
);

create index if not exists ven_rastreos_proximo_idx on ven_rastreos (proximo_intento);

alter table ven_rastreos enable row level security;
-- Solo el servidor (clave de servicio) lee y escribe: sin políticas para anon ni authenticated.
revoke all on ven_rastreos from anon, authenticated;

-- Toma el siguiente pedido para la actualización automática, sin que dos Chrome tomen el mismo: el primero de la lista (`p_candidatos`, ya ordenada del más viejo al
-- más nuevo) que no esté reservado por otro, que no se haya leído hace menos de `p_cada_min` minutos y que no espere un reintento. Lo reserva 3 minutos.
create or replace function ven_tomar_rastreo(p_candidatos uuid[], p_usuario uuid, p_cada_min integer)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v uuid;
  ahora timestamptz := now();
begin
  foreach v in array p_candidatos loop
    insert into ven_rastreos as r (orden_id, empresa, guia, reservado_hasta, reservado_por)
    select o.id, 'wyn', coalesce(o.guia, ''), ahora + interval '3 minutes', p_usuario
    from ven_ordenes o where o.id = v
    on conflict (orden_id) do update
      set reservado_hasta = excluded.reservado_hasta, reservado_por = excluded.reservado_por
      where (r.reservado_hasta is null or r.reservado_hasta < ahora or r.reservado_por = p_usuario)
        and (r.leido_en is null or r.leido_en < ahora - make_interval(mins => p_cada_min))
        and (r.proximo_intento is null or r.proximo_intento < ahora);
    if found then
      return v;
    end if;
  end loop;
  return null;
end;
$$;

revoke all on function ven_tomar_rastreo(uuid[], uuid, integer) from public, anon, authenticated;

-- Revisión: dice si quedó.
select
  case when to_regclass('public.ven_rastreos') is not null then 'sí' else 'no' end as tabla_lista,
  case when exists (select 1 from pg_proc where proname = 'ven_tomar_rastreo') then 'sí' else 'no' end as funcion_lista;
