"use client";

import { useState } from "react";
import { MarcoTabla, Pastilla, claseTdLista, claseThLista } from "@/components/panel/piezas-panel";
import { AvatarPersona } from "@/components/ui/avatar-persona";
import { anilloFoco } from "@/components/ui/field";
import type { ResumenConfirmacion } from "@/lib/tienda/confirmacion";
import type { EstadoPresencia, EstadoRitmo, FilaEquipoConfirmacion, RitmoConfirmacion } from "@/lib/tienda/confirmacion-equipo";
import { equipoDeConfirmacion, type ConsultaConfirmacion } from "./actions";

const num = (n: number) => n.toLocaleString("es-PA");
const pct = (n: number | null) => (n === null ? "—" : `${n.toLocaleString("es-PA")} %`);
const dec = (n: number) => n.toLocaleString("es-PA", { maximumFractionDigits: 1 });

export type TiendaResumen = { id: string; nombre: string; pedidos: number } & ResumenConfirmacion;

/** Tarjetas por tienda con barra segmentada Confirmado / Pendiente / Cancelado (como el desglose por país de Mi Reto Digital). */
export function DesglosePorTienda({ porTienda }: { porTienda: TiendaResumen[] }) {
  if (porTienda.length <= 1) return null;
  return (
    <section aria-label="Desglose por tienda" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {porTienda.map((t) => {
        const pendientes = t.porEtapa.por_confirmar + t.porEtapa.esperando;
        return (
          <div key={t.id} className="flex flex-col gap-2 rounded-lg border border-border bg-card px-4 py-3">
            <div className="flex items-baseline justify-between gap-2">
              <span className="truncate text-sm font-semibold text-foreground">{t.nombre}</span>
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{num(t.pedidos)} pedidos</span>
            </div>
            <div className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              {t.tasa ? <div className="h-full bg-success" style={{ width: `${t.tasa}%` }} /> : null}
              {t.pendiente ? <div className="h-full bg-warning" style={{ width: `${t.pendiente}%` }} /> : null}
              {t.cancelacion ? <div className="h-full bg-destructive" style={{ width: `${t.cancelacion}%` }} /> : null}
            </div>
            <dl className="m-0 grid grid-cols-3 gap-2 text-xs tabular-nums">
              <div>
                <dt className="text-muted-foreground">Confirmado</dt>
                <dd className="m-0 mt-0.5 flex items-baseline gap-1 whitespace-nowrap">
                  <b className="text-sm text-success">{pct(t.tasa)}</b> <span className="text-muted-foreground">{num(t.porEtapa.confirmado)}</span>
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Pendiente</dt>
                <dd className="m-0 mt-0.5 flex items-baseline gap-1 whitespace-nowrap">
                  <b className="text-sm text-warning">{pct(t.pendiente)}</b> <span className="text-muted-foreground">{num(pendientes)}</span>
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Cancelado</dt>
                <dd className="m-0 mt-0.5 flex items-baseline gap-1 whitespace-nowrap">
                  <b className="text-sm text-destructive">{pct(t.cancelacion)}</b> <span className="text-muted-foreground">{num(t.porEtapa.cancelado)}</span>
                </dd>
              </div>
            </dl>
          </div>
        );
      })}
    </section>
  );
}

const RITMO_TEXTO: Record<EstadoRitmo, { etiqueta: string; tono: "exito" | "neutro" | "aviso" | "peligro" }> = {
  al_dia: { etiqueta: "Al día", tono: "exito" },
  normal: { etiqueta: "Normal", tono: "exito" },
  lento: { etiqueta: "Lento", tono: "aviso" },
  atrasado: { etiqueta: "Atrasado", tono: "peligro" },
};

/** Tarjeta de «Ritmo de confirmación»: compara cuánto hay que gestionar para sacar la cola vs a qué ritmo se está confirmando hoy. */
export function RitmoConfirmacionTarjeta({ ritmo }: { ritmo: RitmoConfirmacion }) {
  const badge = RITMO_TEXTO[ritmo.estado];
  return (
    <section aria-label="Ritmo de confirmación" className="flex flex-col justify-between gap-2 rounded-lg border border-border bg-card px-4 py-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="m-0 text-sm font-semibold text-foreground">Ritmo de confirmación</h2>
        <Pastilla tono={badge.tono}>{badge.etiqueta}</Pastilla>
      </div>
      <dl className="m-0 grid grid-cols-2 gap-3 tabular-nums">
        <div>
          <dt className="text-xs text-muted-foreground">Hay que gestionar</dt>
          <dd className="m-0 mt-0.5 text-sm text-foreground">
            {ritmo.hayQueGestionarMin !== null ? (
              <>
                <b className="text-lg">1</b> <span className="text-xs text-muted-foreground">cada {dec(ritmo.hayQueGestionarMin)} min</span>
              </>
            ) : (
              <span className="text-sm font-medium text-success">Al día</span>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Se está gestionando</dt>
          <dd className="m-0 mt-0.5 text-sm text-foreground">
            {ritmo.seEstaGestionandoMin !== null ? (
              <>
                <b className="text-lg">1</b> <span className="text-xs text-muted-foreground">cada {dec(ritmo.seEstaGestionandoMin)} min</span>
              </>
            ) : (
              <span className="text-sm text-muted-foreground">—</span>
            )}
          </dd>
        </div>
      </dl>
    </section>
  );
}

const PRESENCIA: Record<EstadoPresencia, { etiqueta: string; punto: string }> = {
  en_linea: { etiqueta: "En línea", punto: "bg-success" },
  ausente: { etiqueta: "Ausente", punto: "bg-warning" },
  desconectada: { etiqueta: "Desconectada", punto: "bg-muted-foreground/40" },
};

type RangoEquipo = "hoy" | "ayer" | "7" | "rango";

/** Tabla «El equipo»: actividad por asesora con filtro propio (Hoy / Ayer / Últimos 7 días / Rango personalizado) y cadencia. */
export function TablaEquipoConfirmacion({
  equipoInicial,
  consulta,
  hoy,
}: {
  equipoInicial: FilaEquipoConfirmacion[];
  consulta: ConsultaConfirmacion;
  hoy: string;
}) {
  const [rango, setRango] = useState<RangoEquipo>("hoy");
  const [desde, setDesde] = useState(hoy);
  const [hasta, setHasta] = useState(hoy);
  const [filas, setFilas] = useState<FilaEquipoConfirmacion[]>(equipoInicial);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cargar = async (nuevoRango: RangoEquipo, d?: string, h?: string) => {
    setRango(nuevoRango);
    setError(null);
    if (nuevoRango === "hoy" && !d && !h) {
      setFilas(equipoInicial);
      return;
    }
    setCargando(true);
    try {
      const res = await equipoDeConfirmacion(consulta, { periodo: nuevoRango, desde: d, hasta: h });
      if ("error" in res) setError(res.error);
      else setFilas(res.equipo);
    } catch {
      setError("No se pudo cargar el rendimiento del equipo.");
    } finally {
      setCargando(false);
    }
  };

  const maxConfirmados = Math.max(1, ...filas.map((f) => f.confirmados));

  const opciones: { id: RangoEquipo; etiqueta: string }[] = [
    { id: "hoy", etiqueta: "Hoy" },
    { id: "ayer", etiqueta: "Ayer" },
    { id: "7", etiqueta: "Últimos 7 días" },
  ];

  return (
    <section aria-label="El equipo" className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="m-0 mr-1 text-base font-semibold text-foreground">El equipo</h2>
          <div role="group" aria-label="Periodo del equipo" className="flex flex-wrap items-center gap-1 rounded-lg border border-border bg-muted/40 p-0.5">
            {opciones.map((o) => (
              <button
                key={o.id}
                type="button"
                aria-pressed={rango === o.id}
                onClick={() => void cargar(o.id)}
                className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition ${anilloFoco} ${
                  rango === o.id ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {o.etiqueta}
              </button>
            ))}
            <button
              type="button"
              aria-pressed={rango === "rango"}
              onClick={() => setRango("rango")}
              className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition ${anilloFoco} ${
                rango === "rango" ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Rango personalizado
            </button>
          </div>
          {rango === "rango" && (
            <form
              className="flex flex-wrap items-center gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                void cargar("rango", desde, hasta);
              }}
            >
              <label className="sr-only" htmlFor="equipo-desde">Desde</label>
              <input
                id="equipo-desde"
                type="date"
                value={desde}
                max={hoy}
                onChange={(e) => setDesde(e.target.value)}
                className={`h-7 rounded-md border border-border bg-card px-2 text-xs text-foreground ${anilloFoco}`}
              />
              <span className="text-xs text-muted-foreground">–</span>
              <label className="sr-only" htmlFor="equipo-hasta">Hasta</label>
              <input
                id="equipo-hasta"
                type="date"
                value={hasta}
                max={hoy}
                onChange={(e) => setHasta(e.target.value)}
                className={`h-7 rounded-md border border-border bg-card px-2 text-xs text-foreground ${anilloFoco}`}
              />
              <button
                type="submit"
                className={`h-7 cursor-pointer rounded-md bg-primario px-2.5 text-xs font-medium text-white hover:opacity-90 ${anilloFoco}`}
              >
                Aplicar
              </button>
            </form>
          )}
        </div>
        <span className="text-xs text-muted-foreground">cadencia = minutos activos por pedido confirmado</span>
      </div>

      {error ? (
        <p className="m-0 py-4 text-center text-sm text-destructive">{error}</p>
      ) : cargando ? (
        <p className="m-0 py-6 text-center text-sm text-muted-foreground">Cargando rendimiento del equipo…</p>
      ) : filas.length === 0 ? (
        <p className="m-0 py-6 text-center text-sm text-muted-foreground">No hay actividad registrada del equipo en este periodo.</p>
      ) : (
        <MarcoTabla ariaLabel="Rendimiento del equipo de confirmación">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className={`${claseThLista} w-8 text-center`}>#</th>
                <th className={claseThLista}>Persona</th>
                <th className={`${claseThLista} min-w-44`}>Confirmados</th>
                <th className={`${claseThLista} text-right`}>Puestos en espera</th>
                <th className={`${claseThLista} text-right`}>Programados</th>
                <th className={`${claseThLista} text-right`}>Cancelados</th>
                <th className={`${claseThLista} text-right`}>% confirmación</th>
                <th className={`${claseThLista} text-right`}>% cancelación</th>
                <th className={`${claseThLista} text-right`}>Cadencia</th>
              </tr>
            </thead>
            <tbody>
              {filas.map((f, idx) => {
                const p = PRESENCIA[f.presencia];
                const anchoBarra = f.confirmados > 0 ? Math.max(6, Math.round((f.confirmados / maxConfirmados) * 100)) : 0;
                return (
                  <tr key={f.clave} className="hover:bg-muted/35">
                    <td className={`${claseTdLista} text-center font-semibold text-warning tabular-nums`}>{idx + 1}</td>
                    <td className={claseTdLista}>
                      <div className="flex items-center gap-2.5">
                        <span className="relative inline-flex shrink-0">
                          <AvatarPersona nombre={f.nombre} email={f.email} avatarUrl={f.avatarUrl} tamano="sm" />
                          <span aria-hidden="true" className={`absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-card ${p.punto}`} />
                        </span>
                        <span className="flex min-w-0 flex-col leading-tight">
                          <span className="truncate font-medium text-foreground">{f.nombre}</span>
                          <span className="text-[11px] text-muted-foreground">{p.etiqueta}</span>
                        </span>
                      </div>
                    </td>
                    <td className={`${claseTdLista} tabular-nums`}>
                      <div className="flex items-center gap-3">
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                          {anchoBarra > 0 && <div className="h-full rounded-full bg-primario" style={{ width: `${anchoBarra}%` }} />}
                        </div>
                        <span className={`w-8 text-right font-semibold ${f.confirmados > 0 ? "text-primario" : "text-muted-foreground"}`}>
                          {num(f.confirmados)}
                        </span>
                      </div>
                    </td>
                    <td className={`${claseTdLista} text-right tabular-nums ${f.puestosEnEspera > 0 ? "font-medium text-primario" : "text-muted-foreground"}`}>
                      {num(f.puestosEnEspera)}
                    </td>
                    <td className={`${claseTdLista} text-right tabular-nums ${f.programados > 0 ? "font-medium text-foreground" : "text-muted-foreground"}`}>
                      {num(f.programados)}
                    </td>
                    <td className={`${claseTdLista} text-right tabular-nums ${f.cancelados > 0 ? "font-medium text-destructive" : "text-muted-foreground"}`}>
                      {num(f.cancelados)}
                    </td>
                    <td className={`${claseTdLista} text-right tabular-nums font-medium`}>{pct(f.pctConfirmacion)}</td>
                    <td className={`${claseTdLista} text-right tabular-nums ${f.pctCancelacion ? "font-medium text-destructive" : "text-muted-foreground"}`}>
                      {pct(f.pctCancelacion)}
                    </td>
                    <td className={`${claseTdLista} text-right tabular-nums`}>
                      {f.confirmados === 0 ? (
                        <span className="text-xs font-medium text-destructive">sin confirmar</span>
                      ) : f.cadenciaMin === null ? (
                        <span className="text-xs text-muted-foreground">—</span>
                      ) : (
                        <span className={`text-xs font-medium ${f.cadenciaMin <= 15 ? "text-success" : "text-warning"}`}>
                          1 cada {dec(f.cadenciaMin)} min
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </MarcoTabla>
      )}
    </section>
  );
}
