-- Registro de lo que se borra del libro de movimientos, venga de donde venga: la pantalla, una importación, una tarea
-- programada o el editor SQL de Supabase. Guarda la fila completa (para saber qué era y poder devolverla), cuándo, con qué
-- rol y la sentencia que la borró. Pedido de María José (3 dic 2026): cuatro filas de agosto desaparecieron sin rastro.
-- Corre con el rol de quien borra (sin security definer, para que «rol» diga quién fue).
-- Las borradas por el sistema se hacen con la clave de servicio: el rol dice «service_role» y la persona sale de la
-- auditoría de esa acción (misma hora). Las del editor SQL dicen «postgres».

create table if not exists fin_movimientos_borrados (
  id bigint generated always as identity primary key,
  movimiento_id uuid not null,
  periodo date,
  monto numeric,
  descripcion text,
  origen text,
  fila jsonb not null,
  borrado_en timestamptz not null default now(),
  rol text not null default current_user,
  usuario_id uuid,
  sentencia text
);

alter table fin_movimientos_borrados enable row level security;

create index if not exists fin_movimientos_borrados_mov on fin_movimientos_borrados (movimiento_id);
create index if not exists fin_movimientos_borrados_cuando on fin_movimientos_borrados (borrado_en desc);

create or replace function fin_registrar_borrados() returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_usuario uuid;
begin
  begin
    v_usuario := nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'sub', '')::uuid;
  exception when others then
    v_usuario := null;
  end;
  insert into fin_movimientos_borrados (movimiento_id, periodo, monto, descripcion, origen, fila, rol, usuario_id, sentencia)
  select b.id, b.periodo, b.monto, b.descripcion, b.origen, to_jsonb(b), current_user, v_usuario, left(current_query(), 2000)
  from borradas b;
  return null;
end $$;

revoke all on function fin_registrar_borrados() from public, anon, authenticated;

drop trigger if exists fin_movimientos_registrar_borrados on fin_movimientos;
create trigger fin_movimientos_registrar_borrados
  after delete on fin_movimientos
  referencing old table as borradas
  for each statement execute function fin_registrar_borrados();
