"use client";

// Despacho › pistoleo y guías de Servientrega (22 dic 2026). La persona elige la tienda y qué está pistoleando (la tanda); la pistola escribe el N.º de
// pedido y Enter, y la lectura queda guardada. Debajo, las guías Recaudo / Pagado / Cambios del día para copiar o descargar, y el historial por día.

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/toast";
import { anilloFoco, fieldClass, labelClass } from "@/components/ui/field";
import { EstadoVacio } from "@/components/ui/estado-vacio";
import {
  provinciaDeGuia,
  provinciaQueNoCoincide,
  COLUMNAS_GUIA,
  conteoPorTipo,
  defTipo,
  ETIQUETA_GRUPO,
  ETIQUETA_GUIA,
  guiaComoTexto,
  porDia,
  TIPOS_PISTOLEO,
  type GrupoPistoleo,
  type TipoGuia,
  type TipoPistoleo,
  esAsignacionServientrega,
} from "@/lib/despacho/pistoleo";
import type { LecturaPistoleo, GuiaPorRecoger } from "@/lib/despacho/pistoleo-datos";
import { pistolear, quitarLectura } from "./actions";
import { AsignacionDelivery } from "@/components/despacho/asignacion-delivery";
import { RecogidaServientrega } from "@/components/despacho/recogida-servientrega";

const COLOR_GRUPO: Record<GrupoPistoleo, { activo: string; suave: string; punto: string }> = {
  asignacion: { activo: "bg-azul text-white border-azul", suave: "bg-azul-soft text-azul border-azul/30", punto: "bg-azul" },
  devolucion: { activo: "bg-warning text-white border-warning", suave: "bg-warning-soft text-warning border-warning/30", punto: "bg-warning" },
  no_salio: { activo: "bg-destructive text-white border-destructive", suave: "bg-destructive-soft text-destructive border-destructive/30", punto: "bg-destructive" },
};

const GUIAS: TipoGuia[] = ["recaudo", "pagado", "cambios"];

function hora(iso: string): string {
  return new Date(iso).toLocaleTimeString("es-PA", { hour: "numeric", minute: "2-digit", timeZone: "America/Panama" });
}

function nombreDia(dia: string, hoy: string): string {
  if (dia === hoy) return "Hoy";
  const d = new Date(`${dia}T12:00:00`);
  return d.toLocaleDateString("es-PA", { weekday: "long", day: "numeric", month: "short" });
}

export function Pistoleo({
  tiendas,
  lecturas,
  porRecoger,
  hoy,
  puedeEscribir,
  conAsignacion,
  conGuias,
}: {
  tiendas: { id: string; nombre: string }[];
  lecturas: LecturaPistoleo[];
  /** Guías de Servientrega sin recoger; null = falta la migración 1250. */
  porRecoger: GuiaPorRecoger[] | null;
  hoy: string;
  puedeEscribir: boolean;
  /** Lo afinado por persona (30 dic 2026): pistolear lo que sale con Servientrega y ver sus guías. */
  conAsignacion: boolean;
  conGuias: boolean;
}) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [tiendaId, setTiendaId] = useState<string>(tiendas.length === 1 ? tiendas[0].id : "");
  const [tipo, setTipo] = useState<TipoPistoleo | null>(null);
  // Asignación delivery (28 dic 2026, pedido de María José): se elige el repartidor y se pistolean sus pedidos; crea su día en Envíos Delivery.
  const [delivery, setDelivery] = useState(false);
  const [texto, setTexto] = useState("");
  const [ultima, setUltima] = useState<{ tono: "ok" | "aviso" | "error"; mensaje: string } | null>(null);
  const [guardando, iniciar] = useTransition();
  const campo = useRef<HTMLInputElement>(null);

  const deHoy = useMemo(() => lecturas.filter((l) => l.dia === hoy), [lecturas, hoy]);
  const conteos = useMemo(() => conteoPorTipo(deHoy.filter((l) => !tiendaId || l.tiendaId === tiendaId)), [deHoy, tiendaId]);
  const listo = puedeEscribir && !!tiendaId && !!tipo;

  function leer() {
    const valor = texto;
    if (!listo || !tipo || !valor.trim()) return;
    setTexto("");
    iniciar(async () => {
      const r = await pistolear(tipo, tiendaId, valor);
      if ("error" in r) setUltima({ tono: "error", mensaje: r.error });
      else if (r.repetido) setUltima({ tono: "aviso", mensaje: `El pedido ${r.numero} ya estaba leído hoy como «${defTipo(tipo).etiqueta}».` });
      else if (!r.encontrado)
        setUltima({ tono: "aviso", mensaje: `Pedido ${r.numero} guardado, pero no está en Pedidos de tienda: revisa la tienda o el número.` });
      else if (r.aviso) setUltima({ tono: "error", mensaje: `Revisa: el pedido ${r.numero} ${r.aviso}. Quita esta lectura del historial y pistoléalo en la otra sección.` });
      else setUltima({ tono: "ok", mensaje: `Pedido ${r.numero} · ${defTipo(tipo).etiqueta}` });
      router.refresh();
      campo.current?.focus();
    });
  }

  function quitar(id: string) {
    iniciar(async () => {
      const r = await quitarLectura(id);
      if (r.error) mostrarToast(r.error, "destructive");
      else mostrarToast("Lectura quitada.");
      router.refresh();
    });
  }

  const tiposVisibles = TIPOS_PISTOLEO.filter((t) => conAsignacion || !esAsignacionServientrega(t.id));
  const grupos = (["asignacion", "devolucion", "no_salio"] as GrupoPistoleo[]).map((g) => ({ g, tipos: tiposVisibles.filter((t) => t.grupo === g) }));

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="tanda" className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <h2 id="tanda" className="text-sm font-semibold">Tanda de pistoleo</h2>

        <div className="mt-4 flex flex-col gap-2">
          <span className={labelClass} id="tienda-tanda">Tienda</span>
          <div role="radiogroup" aria-labelledby="tienda-tanda" className="flex flex-wrap gap-2">
            {tiendas.map((t) => {
              const activa = t.id === tiendaId;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="radio"
                  aria-checked={activa}
                  onClick={() => {
                    setTiendaId(t.id);
                    campo.current?.focus();
                  }}
                  className={`min-h-10 rounded-md border px-4 text-sm font-medium ${activa ? "border-foreground bg-foreground text-background" : "border-border-control bg-card hover:bg-muted"} ${anilloFoco}`}
                >
                  {t.nombre}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-3">
          <span className={labelClass} id="tipo-tanda">Qué se está pistoleando</span>
          <div role="radiogroup" aria-labelledby="tipo-tanda" className="grid gap-3 md:grid-cols-3">
            {grupos.map(({ g, tipos }) => (
              <div key={g} className="flex flex-col gap-2">
                <span className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  <span aria-hidden="true" className={`h-2 w-2 rounded-full ${COLOR_GRUPO[g].punto}`} />
                  {ETIQUETA_GRUPO[g]}
                </span>
                {tipos.map((t) => {
                  const activo = t.id === tipo;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="radio"
                      aria-checked={activo}
                      onClick={() => {
                        setTipo(t.id);
                        setDelivery(false);
                        campo.current?.focus();
                      }}
                      className={`flex min-h-12 items-center justify-between gap-2 rounded-md border px-3 text-left text-sm font-medium ${activo ? COLOR_GRUPO[g].activo : COLOR_GRUPO[g].suave} ${anilloFoco}`}
                    >
                      <span>{t.etiqueta}</span>
                      <span className="tabular-nums text-xs opacity-90" aria-label={`${conteos[t.id]} hoy`}>
                        {conteos[t.id]}
                      </span>
                    </button>
                  );
                })}
                {g === "asignacion" && puedeEscribir && (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={delivery}
                    onClick={() => {
                      setDelivery(true);
                      setTipo(null);
                    }}
                    className={`flex min-h-12 items-center justify-between gap-2 rounded-md border px-3 text-left text-sm font-medium ${delivery ? COLOR_GRUPO[g].activo : COLOR_GRUPO[g].suave} ${anilloFoco}`}
                  >
                    <span>Asignación delivery</span>
                    <span className="text-xs opacity-90">repartidor</span>
                  </button>
                )}
              </div>
            ))}
          </div>
          {/* Los cinco avisos quedan siempre a la vista; el elegido se resalta. */}
          <ul className="grid gap-2 text-sm md:grid-cols-3">
            {tiposVisibles.map((t) => (
              <li key={t.id} className={`flex gap-2 rounded-md px-2 py-1.5 ${t.id === tipo ? COLOR_GRUPO[t.grupo].suave : "text-muted-foreground"}`}>
                <span aria-hidden="true" className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${COLOR_GRUPO[t.grupo].punto}`} />
                <span>
                  <span className="font-medium text-foreground">{t.etiqueta}:</span> {t.explicacion}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <form
          className="mt-5 flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            leer();
          }}
        >
          <label htmlFor="lectura-pistola" className={labelClass}>
            N.º de pedido
          </label>
          <div className="flex gap-2">
            <input
              id="lectura-pistola"
              ref={campo}
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              disabled={!listo}
              autoComplete="off"
              inputMode="text"
              placeholder={listo ? "Ej: 1234 (la pistola escribe y pulsa Enter)" : "Elige la tienda y qué se pistolea"}
              className={`${fieldClass} flex-1 font-mono text-base`}
            />
            <button
              type="submit"
              disabled={!listo || !texto.trim() || guardando}
              className={`min-h-10 rounded-md bg-foreground px-4 text-sm font-medium text-background disabled:opacity-50 ${anilloFoco}`}
            >
              Guardar
            </button>
          </div>
          <p role="status" aria-live="polite" className="min-h-6 text-sm">
            {ultima && (
              <span className={ultima.tono === "ok" ? "text-success" : ultima.tono === "aviso" ? "text-warning" : "text-destructive"}>{ultima.mensaje}</span>
            )}
          </p>
        </form>
      </section>

      {delivery && puedeEscribir && <AsignacionDelivery hoy={hoy} alCerrar={() => setDelivery(false)} />}

      {conGuias ? (
        <Guias lecturas={deHoy} porRecoger={puedeEscribir ? porRecoger : null} hoy={hoy} />
      ) : (
        puedeEscribir &&
        porRecoger && (
          <section aria-labelledby="recogida" className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
            <h2 id="recogida" className="text-sm font-semibold">Entrega a Servientrega</h2>
            <RecogidaServientrega pendientes={porRecoger} hoy={hoy} />
          </section>
        )
      )}

      <Historial lecturas={lecturas} hoy={hoy} puedeEscribir={puedeEscribir} quitar={quitar} />
    </div>
  );
}

function Guias({ lecturas, porRecoger, hoy }: { lecturas: LecturaPistoleo[]; porRecoger: GuiaPorRecoger[] | null; hoy: string }) {
  const { mostrarToast } = useToast();
  const [guia, setGuia] = useState<TipoGuia>("recaudo");
  const filas = lecturas.filter((l) => l.guia === guia && l.datosGuia);
  const sinPedido = lecturas.filter((l) => l.guia === guia && l.sinPedido).length;
  const datos = filas.map((l) => l.datosGuia!).sort((a, b) => a.numero.localeCompare(b.numero, "es", { numeric: true }));

  const sinProvincia = datos.filter((d) => !provinciaDeGuia(d.provincia, d.corregimiento));
  const otraProvincia = datos.flatMap((d) => {
    const p = provinciaQueNoCoincide(d.provincia, d.corregimiento);
    return p ? [{ ...p, numero: d.numero, lugar: d.corregimiento }] : [];
  });

  async function copiar() {
    try {
      await navigator.clipboard.writeText(guiaComoTexto(datos, guia));
      mostrarToast(`Guía ${ETIQUETA_GUIA[guia]} copiada (${datos.length}).`);
    } catch {
      mostrarToast("El navegador no dejó copiar. Usa «Descargar».", "destructive");
    }
  }

  async function descargar() {
    const { filasAXlsx } = await import("@/lib/proveedor/excel");
    const buf = await filasAXlsx(
      ETIQUETA_GUIA[guia],
      COLUMNAS_GUIA.map((c) => ({ titulo: c.titulo, tipo: c.dinero ? "dinero" : typeof c.valor(datos[0], guia) === "number" ? "entero" : "texto" })),
      datos.map((d) => COLUMNAS_GUIA.map((c) => c.valor(d, guia))),
      undefined,
      { fondoTitulos: true },
    );
    const url = URL.createObjectURL(new Blob([new Uint8Array(buf)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `guia-${guia}-${new Date().toISOString().slice(0, 10)}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section aria-labelledby="guias" className="rounded-lg border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-muted px-4 py-3">
        <h2 id="guias" className="text-sm font-semibold">Guías de Servientrega de hoy</h2>
        <div role="tablist" aria-label="Tipo de guía" className="flex gap-1">
          {GUIAS.map((g) => {
            const n = lecturas.filter((l) => l.guia === g).length;
            return (
              <button
                key={g}
                type="button"
                role="tab"
                aria-selected={g === guia}
                onClick={() => setGuia(g)}
                className={`min-h-9 rounded-md px-3 text-sm ${g === guia ? "bg-foreground text-background" : "hover:bg-card"} ${anilloFoco}`}
              >
                {ETIQUETA_GUIA[g]} <span className="tabular-nums opacity-80">{n}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="flex flex-col gap-3 p-4">
        {porRecoger && <RecogidaServientrega pendientes={porRecoger} hoy={hoy} />}
        {sinPedido > 0 && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-warning" />
            {sinPedido === 1 ? "1 pedido leído no está" : `${sinPedido} pedidos leídos no están`} en Pedidos de tienda y no sale en la guía.
          </p>
        )}
        {sinProvincia.length > 0 && (
          <p className="flex items-center gap-2 text-sm text-destructive">
            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-destructive" />
            Falta la provincia en {sinProvincia.map((d) => `#${d.numero}`).join(", ")}. Servientrega la exige: complétala antes de cargar la guía.
          </p>
        )}
        {otraProvincia.length > 0 && (
          <div className="flex items-start gap-2 text-sm text-destructive">
            <span aria-hidden="true" className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-destructive" />
            <div>
              <p>La provincia no coincide con el corregimiento. Corrígela antes de cargar la guía:</p>
              <ul className="list-none p-0">
                {otraProvincia.map((o) => (
                  <li key={o.numero}>
                    #{o.numero}: dice {o.guardada} y {o.lugar} es de {o.delLugar}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
        {datos.length === 0 ? (
          <EstadoVacio mensaje={`Todavía no hay pedidos para la guía ${ETIQUETA_GUIA[guia]}.`} />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="tabla-datos w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-muted-foreground">
                    {COLUMNAS_GUIA.map((c) => (
                      <th key={c.titulo} scope="col" className="whitespace-nowrap px-2 py-2 font-medium">
                        {c.titulo}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {datos.map((d) => (
                    <tr key={d.numero} className="border-t border-border">
                      {COLUMNAS_GUIA.map((c) => {
                        const v = c.valor(d, guia);
                        return (
                          <td key={c.titulo} className={`px-2 py-2 ${c.dinero ? "text-right tabular-nums" : ""}`}>
                            {v === null || v === "" ? c.titulo === "PROVINCIA" ? <span className="text-destructive">Falta</span> : null : c.dinero ? Number(v).toFixed(2) : String(v)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={copiar} className={`min-h-10 rounded-md border border-border-control bg-card px-4 text-sm font-medium hover:bg-muted ${anilloFoco}`}>
                Copiar guía {ETIQUETA_GUIA[guia]}
              </button>
              <button type="button" onClick={descargar} className={`min-h-10 rounded-md border border-azul/40 bg-azul-soft px-4 text-sm font-medium text-azul ${anilloFoco}`}>
                Descargar Excel
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

function Historial({
  lecturas,
  hoy,
  puedeEscribir,
  quitar,
}: {
  lecturas: LecturaPistoleo[];
  hoy: string;
  puedeEscribir: boolean;
  quitar: (id: string) => void;
}) {
  const dias = porDia(lecturas);
  return (
    <section aria-labelledby="historial" className="flex flex-col gap-2">
      <h2 id="historial" className="text-sm font-semibold">Historial</h2>
      {dias.length === 0 && <EstadoVacio mensaje="Todavía no hay lecturas." />}
      {dias.map(({ dia, lecturas: ls }) => {
        const c = conteoPorTipo(ls);
        return (
          <details key={dia} className="rounded-lg border border-border bg-card" open={dia === hoy}>
            <summary className={`flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm ${anilloFoco}`}>
              <span className="font-medium capitalize">{nombreDia(dia, hoy)}</span>
              <span className="text-muted-foreground tabular-nums">{ls.length} lecturas</span>
              <span className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                {TIPOS_PISTOLEO.filter((t) => c[t.id] > 0).map((t) => (
                  <span key={t.id} className="flex items-center gap-1">
                    <span aria-hidden="true" className={`h-2 w-2 rounded-full ${COLOR_GRUPO[t.grupo].punto}`} />
                    {t.etiqueta} {c[t.id]}
                  </span>
                ))}
              </span>
            </summary>
            <ul className="divide-y divide-border border-t border-border">
              {ls.map((l) => (
                <li key={l.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-sm">
                  <span className="w-16 tabular-nums text-muted-foreground">{hora(l.leidoEn)}</span>
                  <span className="font-mono font-medium">{l.numero}</span>
                  <span>{l.tienda}</span>
                  <span className="flex items-center gap-1.5">
                    <span aria-hidden="true" className={`h-2 w-2 rounded-full ${COLOR_GRUPO[defTipo(l.tipo).grupo].punto}`} />
                    {defTipo(l.tipo).etiqueta}
                  </span>
                  {l.enEspera && <span className="font-medium text-destructive">Pago en espera: no mandar</span>}
                  {l.sinPedido && <span className="text-warning">No está en Pedidos de tienda</span>}
                  <span className="text-muted-foreground">{l.leidoPor ?? ""}</span>
                  {puedeEscribir && dia === hoy && (
                    <button type="button" onClick={() => quitar(l.id)} className={`ml-auto min-h-9 rounded-md px-2 text-sm text-destructive hover:bg-destructive-soft ${anilloFoco}`}>
                      Quitar
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </details>
        );
      })}
    </section>
  );
}
