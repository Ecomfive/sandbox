-- Equipo › Puestos: el país de un puesto (21 dic 2026, pedido de Alcides). Null = equipo central (sirve a todos los países);
-- un código (PA, CR, MX, HN, VE, NI…) = puesto local de ese país. El organigrama los dibuja en dos bloques: equipo central y países.
alter table puestos add column if not exists pais text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'puestos_pais_codigo') then
    alter table puestos add constraint puestos_pais_codigo check (pais is null or pais ~ '^[A-Z]{2}$');
  end if;
end $$;
