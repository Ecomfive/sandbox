"use client";

import { useState, useTransition } from "react";
import { crearEspacio, guardarMiembro, renombrarEspacio } from "@/lib/espacios/acciones";

export interface PersonaFila {
  id: string;
  nombre: string;
  email: string;
}
export interface EspacioFila {
  id: string;
  nombre: string;
  esPrimero: boolean;
  tiendas: number;
  roles: { id: string; nombre: string }[];
  miembros: { perfilId: string; rolId: string | null; activo: boolean }[];
}

const SIN_ROL = "";

export function PanelEspacios({ espacios, personas, puedeCrear }: { espacios: EspacioFila[]; personas: PersonaFila[]; puedeCrear: boolean }) {
  const [nombre, setNombre] = useState("");
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <div className="mt-4 flex flex-col gap-4">
      <section className="rounded-xl border border-border bg-card p-4">
        <h2 className="text-sm font-semibold">Un espacio nuevo</h2>
        <p className="mt-0.5 text-sm text-muted-foreground">Nace vacío: sin tiendas, datos, conexiones ni configuración de otro espacio. Después se dice quién entra.</p>
        <form
          className="mt-3 flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setMensaje(null);
            start(async () => {
              const r = await crearEspacio(nombre);
              if (r.ok) {
                setNombre("");
                window.location.reload();
              } else setMensaje(r.error);
            });
          }}
        >
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre de la operación" maxLength={80} disabled={!puedeCrear || pending}
            className="min-h-9 w-72 rounded-md border border-border-control bg-background px-3 text-sm disabled:opacity-60" />
          <button type="submit" disabled={!puedeCrear || pending || nombre.trim().length < 2}
            className="min-h-9 rounded-md bg-primario px-4 text-sm font-medium text-white disabled:opacity-50">
            Crear
          </button>
        </form>
        {!puedeCrear && <p className="mt-2 text-xs text-muted-foreground">Crear espacios está apagado hasta terminar y probar el aislamiento de datos entre espacios.</p>}
        {mensaje && <p role="alert" className="mt-2 text-sm text-danger">{mensaje}</p>}
      </section>

      {espacios.map((e) => (
        <TarjetaEspacio key={e.id} espacio={e} personas={personas} />
      ))}
    </div>
  );
}

function TarjetaEspacio({ espacio, personas }: { espacio: EspacioFila; personas: PersonaFila[] }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  /** El nombre que se está escribiendo; null = no se está cambiando. */
  const [nuevo, setNuevo] = useState<string | null>(null);
  const activos = new Map(espacio.miembros.filter((m) => m.activo).map((m) => [m.perfilId, m.rolId]));
  const rolDe = (id: string) => espacio.roles.find((r) => r.id === activos.get(id))?.nombre ?? null;

  function guardar(perfilId: string, entra: boolean, rolId: string | null) {
    setError(null);
    start(async () => {
      const r = await guardarMiembro(espacio.id, perfilId, entra, rolId);
      if (r.ok) window.location.reload();
      else setError(r.error);
    });
  }

  function guardarNombre() {
    if (nuevo === null || pending) return;
    if (nuevo.trim() === espacio.nombre) return setNuevo(null);
    setError(null);
    start(async () => {
      const r = await renombrarEspacio(espacio.id, nuevo);
      if (r.ok) window.location.reload();
      else setError(r.error);
    });
  }

  return (
    <section className="rounded-xl border border-border bg-card">
      <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
        {nuevo === null ? (
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="truncate text-sm font-semibold">{espacio.nombre}</h2>
            <button type="button" onClick={() => setNuevo(espacio.nombre)} aria-label={`Cambiar el nombre de ${espacio.nombre}`}
              className="shrink-0 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted">
              Cambiar nombre
            </button>
          </div>
        ) : (
          <form className="flex min-w-0 flex-wrap items-center gap-2" onSubmit={(ev) => { ev.preventDefault(); guardarNombre(); }}>
            <input value={nuevo} onChange={(ev) => setNuevo(ev.target.value)} onKeyDown={(ev) => { if (ev.key === "Escape") setNuevo(null); }} maxLength={80} autoFocus disabled={pending}
              aria-label="Nombre del espacio" className="min-h-8 w-64 rounded-md border border-border-control bg-background px-2 text-sm" />
            <button type="submit" disabled={pending || nuevo.trim().length < 2} className="min-h-8 rounded-md bg-primario px-3 text-xs font-medium text-white disabled:opacity-50">Guardar</button>
            <button type="button" disabled={pending} onClick={() => { setNuevo(null); setError(null); }} className="min-h-8 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted">Cancelar</button>
          </form>
        )}
        <span className="text-xs text-muted-foreground">{espacio.tiendas} {espacio.tiendas === 1 ? "tienda" : "tiendas"} · {activos.size} {activos.size === 1 ? "persona" : "personas"}</span>
      </header>
      <div className="p-4">
        <h3 className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Quién entra</h3>
        {espacio.esPrimero && <p className="mb-2 text-xs text-muted-foreground">Este espacio se maneja en «Usuarios y roles»: aquí solo se ve.</p>}
        <ul className="grid gap-1.5 sm:grid-cols-2">
          {personas.map((p) => {
            const entra = activos.has(p.id);
            return (
              <li key={p.id} className={`flex items-center gap-2 rounded-md border px-3 py-2 text-sm ${entra ? "border-primario/30 bg-primario/5" : "border-border"}`}>
                <input type="checkbox" checked={entra} disabled={espacio.esPrimero || pending} aria-label={`${p.nombre} entra a ${espacio.nombre}`}
                  onChange={(ev) => guardar(p.id, ev.target.checked, activos.get(p.id) ?? null)} />
                <span className="min-w-0 flex-1 truncate" title={p.email}>{p.nombre}</span>
                {entra && (
                  espacio.esPrimero ? (
                    <span className="text-xs text-muted-foreground">{rolDe(p.id) ?? "Sin rol propio aquí"}</span>
                  ) : (
                    <select value={activos.get(p.id) ?? SIN_ROL} disabled={pending} aria-label={`Rol de ${p.nombre} en ${espacio.nombre}`}
                      onChange={(ev) => guardar(p.id, true, ev.target.value || null)}
                      className="min-h-8 rounded-md border border-border-control bg-background px-2 text-xs">
                      <option value={SIN_ROL}>Sin rol propio aquí</option>
                      {espacio.roles.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
                    </select>
                  )
                )}
              </li>
            );
          })}
        </ul>
        {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
        <p className="mt-3 text-xs text-muted-foreground">Mover tiendas de un espacio a otro llega en la siguiente etapa (arrastra sus pedidos y datos: se hace con pruebas).</p>
      </div>
    </section>
  );
}
