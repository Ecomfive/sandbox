"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { anilloFoco, fieldClass } from "@/components/ui/field";
import { nombreEstado } from "@/lib/despacho/etiquetas";
import { diaCorto, esFueraDeRuta, GRUPOS_REPROGRAMADOS, MAX_SALIDAS } from "@/lib/despacho/reprogramados";
import type { PorSalir, Realizado } from "@/lib/despacho/reprogramados-servidor";
import { fueraDeRutaAAtencion, programarReprogramado, sacarARuta } from "@/app/(app)/despacho-ciudad/reprogramados-actions";
import type { RepartidorAsignable } from "@/app/(app)/despacho-ciudad/asignacion-actions";

const plata = (n: number | null) => (n === null ? "—" : `$${n.toFixed(2)}`);
const botonChico = `min-h-8 rounded-md border border-border bg-card px-2.5 text-xs font-medium hover:bg-muted disabled:opacity-50 ${anilloFoco}`;
const chip = (activo: boolean) =>
  `inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-medium ${anilloFoco} ${activo ? "border-primario bg-primario-suave text-primario" : "border-border bg-card text-foreground-soft hover:bg-muted"}`;
const sinTildes = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase();

type Aviso = { tono: "ok" | "error"; lineas: string[] };

/**
 * Envíos Delivery › Reprogramados (29 dic 2026, pantalla 3 del PDF de María José): una sola lista por fecha, como el estante. Se marcan los que salen, se
 * elige «Enviar con» y «Sacar a ruta»: entran en la ficha de ese delivery (y en su app) sin pistolearlos, y aquí pasan a Realizados.
 */
export function TableroReprogramados({
  porSalir,
  realizados,
  hoy,
  repartidores,
  puedeEscribir,
}: {
  porSalir: PorSalir[];
  realizados: Realizado[];
  hoy: string;
  repartidores: RepartidorAsignable[];
  puedeEscribir: boolean;
}) {
  const router = useRouter();
  const [vista, setVista] = useState<"salir" | "realizados">("salir");
  const [tienda, setTienda] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [marcados, setMarcados] = useState<string[]>([]);
  const [courier, setCourier] = useState("");
  const [dia, setDia] = useState(hoy);
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [tercera, setTercera] = useState<string[] | null>(null);
  const [programando, setProgramando] = useState<string | null>(null);
  const [guardando, iniciar] = useTransition();

  const nombreDe = (c: string | null) => (c ? (repartidores.find((r) => sinTildes(r.courier) === sinTildes(c))?.nombre ?? c) : "—");
  const tiendas = useMemo(() => [...new Set([...porSalir, ...realizados].map((f) => f.tienda).filter(Boolean) as string[])].sort(), [porSalir, realizados]);
  const pasa = (f: { tienda: string | null; numero: string | null }) =>
    (!tienda || f.tienda === tienda) && (!busqueda.trim() || sinTildes(f.numero ?? "").includes(sinTildes(busqueda.trim())));
  const salir = porSalir.filter(pasa);
  const hechos = realizados.filter(pasa);
  const vencidos = porSalir.filter((f) => f.grupo === "atrasados").length;

  const alternar = (id: string) => setMarcados((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id]));
  const sacar = (confirmarTercera = false) => {
    setAviso(null);
    if (!courier) return setAviso({ tono: "error", lineas: ["Elige con quién se va («Enviar con»)."] });
    iniciar(async () => {
      const r = await sacarARuta({ itemIds: marcados, courier, dia, confirmarTercera });
      if ("error" in r) return setAviso({ tono: "error", lineas: [r.error] });
      if (r.terceraPorConfirmar?.length) {
        setTercera(r.terceraPorConfirmar);
        if (r.noSalieron.length) setAviso({ tono: "error", lineas: r.noSalieron });
        return;
      }
      setTercera(null);
      const lineas = [r.sacados.length ? `${r.sacados.length === 1 ? "Salió" : "Salieron"} con ${nombreDe(courier)} el ${diaCorto(dia)}: ${r.sacados.join(", ")}.` : "", ...r.noSalieron].filter(Boolean);
      setAviso({ tono: r.noSalieron.length ? "error" : "ok", lineas });
      if (r.sacados.length) setMarcados([]);
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Escoger tienda" value={tienda} onChange={(e) => setTienda(e.target.value)} className={`${fieldClass} w-auto`}>
          <option value="">Todas las tiendas</option>
          {tiendas.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <input type="search" aria-label="Buscar pedido" placeholder="Buscar pedido" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} className={`${fieldClass} w-48`} />
        <nav aria-label="Ver" className="flex gap-1.5">
          <button type="button" aria-pressed={vista === "salir"} onClick={() => setVista("salir")} className={chip(vista === "salir")}>
            Por salir <b>{salir.length}</b>
          </button>
          <button type="button" aria-pressed={vista === "realizados"} onClick={() => setVista("realizados")} className={chip(vista === "realizados")}>
            Realizados <b>{hechos.length}</b>
          </button>
        </nav>
        {vencidos > 0 && <span className="text-[13px] font-medium text-destructive">{vencidos} con la fecha vencida</span>}
      </div>

      {vista === "salir" && puedeEscribir && (
        <section aria-label="Sacar a ruta" className="flex flex-col gap-2 rounded-xl border border-primario/30 bg-card p-3">
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
              Enviar con
              <select value={courier} onChange={(e) => setCourier(e.target.value)} className={`${fieldClass} font-normal`}>
                <option value="">Elige el delivery</option>
                {repartidores.map((r) => (
                  <option key={r.courier} value={r.courier}>
                    {r.nombre}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
              Sale el
              <input type="date" value={dia} min={hoy} onChange={(e) => e.target.value && setDia(e.target.value)} className={`${fieldClass} font-normal`} />
            </label>
            <button type="button" disabled={!marcados.length || guardando} onClick={() => sacar(false)} className={`boton-neon min-h-10 rounded-md px-4 text-sm font-medium text-white disabled:opacity-50 ${anilloFoco}`}>
              Sacar a ruta ({marcados.length})
            </button>
          </div>
          <p className="m-0 text-xs text-muted-foreground">
            Marca los que van a salir. No hay que pistolearlos: el paquete ya está armado en el estante. Al sacarlo a ruta entra en la ficha del delivery y en su app, y aquí queda en Realizados. Solo sale lo
            ya recibido en bodega.
          </p>
          {tercera && (
            <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-[13px]">
              <span>
                <b>{tercera.join(", ")}</b> ya {tercera.length === 1 ? "salió" : "salieron"} {MAX_SALIDAS} veces. Si sale otra vez, se avisa a Administración.
              </span>
              <button type="button" disabled={guardando} onClick={() => sacar(true)} className={botonChico}>
                Sacar igual
              </button>
              <button type="button" onClick={() => setTercera(null)} className={botonChico}>
                Cancelar
              </button>
            </div>
          )}
        </section>
      )}
      {aviso && (
        <div role={aviso.tono === "error" ? "alert" : "status"} className={`rounded-lg border px-3 py-2 text-[13px] ${aviso.tono === "error" ? "border-destructive/40 text-destructive" : "border-primario/30 text-primario"}`}>
          {aviso.lineas.map((l) => (
            <p key={l} className="m-0">
              {l}
            </p>
          ))}
        </div>
      )}

      {vista === "salir" &&
        (salir.length === 0 ? (
          <p className="m-0 rounded-lg border border-border bg-card px-4 py-3 text-sm text-muted-foreground">No hay pedidos reprogramados por salir{tienda || busqueda ? " con estos filtros" : ""}.</p>
        ) : (
          GRUPOS_REPROGRAMADOS.map((g) => {
            const filas = salir.filter((f) => f.grupo === g.id);
            if (!filas.length) return null;
            const ids = filas.map((f) => f.itemId);
            const todos = ids.every((id) => marcados.includes(id));
            return (
              <section key={g.id} aria-label={g.titulo} className="flex flex-col gap-1.5">
                <h2 className="m-0 flex items-baseline gap-2 text-sm font-bold text-primario">
                  {g.titulo}
                  {g.id === "hoy" && <span className="font-medium text-muted-foreground">{diaCorto(hoy)}</span>}
                  <span className="text-xs font-medium text-muted-foreground">
                    {filas.length} pedido{filas.length === 1 ? "" : "s"}
                  </span>
                </h2>
                <div className="overflow-x-auto rounded-lg border border-border bg-card">
                  <table className="w-full min-w-[980px] border-collapse text-[13px]">
                    <thead>
                      <tr className="border-b border-border text-left text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                        <th className="w-8 px-2 py-2">
                          {puedeEscribir && <input type="checkbox" aria-label={`Marcar todos: ${g.titulo}`} checked={todos} onChange={() => setMarcados((m) => (todos ? m.filter((x) => !ids.includes(x)) : [...new Set([...m, ...ids])]))} />}
                        </th>
                        <th className="px-2 py-2">Pedido</th>
                        <th className="px-2 py-2">Lo recibe el</th>
                        <th className="px-2 py-2">Horario</th>
                        <th className="px-2 py-2">Lo reprogramó</th>
                        <th className="px-2 py-2">Último delivery</th>
                        <th className="px-2 py-2 text-center">Salidas</th>
                        <th className="px-2 py-2 text-right">$ por cobrar</th>
                        <th className="px-2 py-2">Por qué volvió</th>
                        <th className="px-2 py-2">Nota</th>
                        <th className="px-2 py-2">Paquete</th>
                        <th className="px-2 py-2" />
                      </tr>
                    </thead>
                    <tbody>
                      {filas.map((f) => (
                        <FilaPorSalir
                          key={f.itemId}
                          f={f}
                          marcado={marcados.includes(f.itemId)}
                          alMarcar={() => alternar(f.itemId)}
                          puedeEscribir={puedeEscribir}
                          nombreDe={nombreDe}
                          abierta={programando === f.itemId}
                          alProgramar={() => setProgramando((p) => (p === f.itemId ? null : f.itemId))}
                          repartidores={repartidores}
                          hoy={hoy}
                          alGuardar={(texto) => {
                            setProgramando(null);
                            setAviso({ tono: "ok", lineas: [texto] });
                            router.refresh();
                          }}
                        />
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            );
          })
        ))}

      {vista === "realizados" &&
        (hechos.length === 0 ? (
          <p className="m-0 rounded-lg border border-border bg-card px-4 py-3 text-sm text-muted-foreground">Todavía no hay realizados en los últimos 30 días.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border bg-card">
            <table className="w-full min-w-[820px] border-collapse text-[13px]">
              <thead>
                <tr className="border-b border-border text-left text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                  <th className="px-2 py-2">Pedido</th>
                  <th className="px-2 py-2">Volvió el</th>
                  <th className="px-2 py-2">Por qué volvió</th>
                  <th className="px-2 py-2">Salió el</th>
                  <th className="px-2 py-2">Lo llevó</th>
                  <th className="px-2 py-2">Cómo terminó</th>
                  <th className="px-2 py-2 text-center">Salidas</th>
                </tr>
              </thead>
              <tbody>
                {hechos.map((f) => (
                  <tr key={f.itemId} className="border-b border-border last:border-0">
                    <td className="px-2 py-2 font-semibold">
                      {f.numero} <span className="font-normal text-muted-foreground">{f.tienda}</span>
                    </td>
                    <td className="px-2 py-2">{diaCorto(f.fecha)}</td>
                    <td className="px-2 py-2">{f.motivo ?? "—"}</td>
                    <td className="px-2 py-2">{diaCorto(f.salida.fecha)}</td>
                    <td className="px-2 py-2">{nombreDe(f.salida.courier)}</td>
                    <td className="px-2 py-2">{f.salida.estado && f.salida.estado !== "RECOLECTADO" ? nombreEstado(f.salida.estado, f.salida.formaPago) : "En ruta"}</td>
                    <td className="px-2 py-2 text-center">{f.salidas + 1}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
    </div>
  );
}

function FilaPorSalir({
  f,
  marcado,
  alMarcar,
  puedeEscribir,
  nombreDe,
  abierta,
  alProgramar,
  repartidores,
  hoy,
  alGuardar,
}: {
  f: PorSalir;
  marcado: boolean;
  alMarcar: () => void;
  puedeEscribir: boolean;
  nombreDe: (c: string | null) => string;
  abierta: boolean;
  alProgramar: () => void;
  repartidores: RepartidorAsignable[];
  hoy: string;
  alGuardar: (texto: string) => void;
}) {
  const [fecha, setFecha] = useState(f.para && f.para >= hoy ? f.para : hoy);
  const [lleva, setLleva] = useState(repartidores.find((r) => sinTildes(r.courier) === sinTildes(f.lleva ?? ""))?.courier ?? "");
  const [horario, setHorario] = useState(f.horario ?? "");
  const [error, setError] = useState<string | null>(null);
  const [guardando, iniciar] = useTransition();
  const fuera = esFueraDeRuta(f.motivo);
  const nota = (f.comentario ?? "").split(" · ").filter((p) => p && p !== f.motivo && !/^pasa al \d/.test(p)).join(" · ");
  const guardar = () =>
    iniciar(async () => {
      setError(null);
      const r = await programarReprogramado({ itemId: f.itemId, fecha, courier: lleva || null, horario });
      if ("error" in r) return setError(r.error);
      alGuardar(`${f.numero}: queda para el ${diaCorto(fecha)}${lleva ? ` con ${nombreDe(lleva)}` : ""}.`);
    });
  const aAtencion = () =>
    iniciar(async () => {
      setError(null);
      const r = await fueraDeRutaAAtencion(f.itemId);
      if ("error" in r) return setError(r.error);
      alGuardar(`${f.numero}: pasa a Devoluciones para que atención al cliente contacte al cliente.`);
    });
  return (
    <>
      <tr className={`border-b border-border last:border-0 ${marcado ? "bg-primario-suave/60" : ""}`}>
        <td className="px-2 py-2">{puedeEscribir && <input type="checkbox" aria-label={`Marcar ${f.numero}`} checked={marcado} onChange={alMarcar} />}</td>
        <td className="px-2 py-2 font-semibold whitespace-nowrap">
          {f.numero} <span className="font-normal text-muted-foreground">{f.tienda}</span>
        </td>
        <td className="px-2 py-2 whitespace-nowrap">{f.para ? diaCorto(f.para) : <span className="text-destructive">Sin fecha</span>}</td>
        <td className="px-2 py-2">{f.horario ?? "A cualquier hora"}</td>
        <td className="px-2 py-2">{f.reprogramadoPor ?? nombreDe(f.courier)}</td>
        <td className="px-2 py-2">{nombreDe(f.courier)}</td>
        <td className={`px-2 py-2 text-center ${f.salidas >= MAX_SALIDAS ? "font-bold text-destructive" : ""}`}>{f.salidas}</td>
        <td className="px-2 py-2 text-right">{plata(f.porCobrar)}</td>
        <td className="px-2 py-2">{f.motivo ?? "—"}</td>
        <td className="max-w-56 px-2 py-2 text-muted-foreground">{nota || "—"}</td>
        <td className="px-2 py-2 whitespace-nowrap">{f.recibido ? <span className="text-primario">Recibido ✓</span> : <span className="text-destructive">Falta recibirlo</span>}</td>
        <td className="px-2 py-2 text-right">
          {puedeEscribir && (
            <button type="button" onClick={alProgramar} className={botonChico}>
              {fuera && !f.para ? "¿Quién lo lleva?" : "Cambiar fecha"}
            </button>
          )}
        </td>
      </tr>
      {abierta && (
        <tr className="border-b border-border bg-muted/40">
          <td />
          <td colSpan={11} className="px-2 py-2">
            <div className="flex flex-wrap items-end gap-3">
              {fuera && <span className="text-xs text-muted-foreground">Fuera de ruta: elige quién lo lleva y qué día.</span>}
              <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
                Lo lleva
                <select value={lleva} onChange={(e) => setLleva(e.target.value)} className={`${fieldClass} font-normal`}>
                  <option value="">Sin elegir</option>
                  {repartidores.map((r) => (
                    <option key={r.courier} value={r.courier}>
                      {r.nombre}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
                Fecha
                <input type="date" value={fecha} min={hoy} onChange={(e) => e.target.value && setFecha(e.target.value)} className={`${fieldClass} font-normal`} />
              </label>
              <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
                Horario
                <input value={horario} maxLength={80} placeholder="A cualquier hora" onChange={(e) => setHorario(e.target.value)} className={`${fieldClass} w-48 font-normal`} />
              </label>
              <button type="button" disabled={guardando} onClick={guardar} className={`boton-neon min-h-10 rounded-md px-4 text-sm font-medium text-white disabled:opacity-50 ${anilloFoco}`}>
                Guardar
              </button>
              {fuera && (
                <button type="button" disabled={guardando} onClick={aAtencion} className={`min-h-10 rounded-md border border-border bg-card px-3 text-sm font-medium hover:bg-muted disabled:opacity-50 ${anilloFoco}`}>
                  Que atención al cliente lo contacte
                </button>
              )}
              {error && <span className="text-xs text-destructive">{error}</span>}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
