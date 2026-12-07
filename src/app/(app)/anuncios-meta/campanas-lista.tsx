"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { IconoComp } from "@/components/tabla/botones-vista";
import { ListaDatos } from "@/components/tabla/lista-datos";
import { AnunciosIcon, ChevronRightIcon, EtiquetaIcon, EstadoIcon, MargenIcon, PersonaIcon, ProductoIcon, TiendaIcon, CalendarioIcon, FiltroIcon } from "@/lib/nav-icons";
import { PRESETS_COLUMNAS, type ClaveColumna } from "@/lib/meta-ads/columnas";
import { confiable, dolares } from "@/lib/meta-ads/metricas";
import { ordenarPor } from "@/lib/meta-ads/orden";
import { CRITERIOS_CAMPANAS, ORDEN_CAMPANAS } from "@/lib/meta-ads/orden-listas";
import type { CuentaVista } from "@/lib/meta-ads/datos";
import { faltanEtiquetas } from "@/lib/meta-ads/sugerencias";
import type { AnuncioVista, CampanaVista } from "@/lib/meta-ads/vistas";
import type { NombreFilas } from "@/lib/tabla/pie";
import { EVENTO_ABRIR_CAMPANA } from "./campanas-por-veredicto";
import { DEF_CAMPANAS, NOMBRE_VEREDICTO, veredictoDe } from "./def-campanas";
import { BarraApilada, coloresDeAngulos } from "./graficas";
import { FichaCampana } from "./ficha-campana";
import { conSigno } from "./ganancia-campana";
import { Badge } from "@/components/ui/badge";
import { CeldasColumnas, EncabezadoColumnas, estiloRejilla, SelectorColumnasMeta, useColumnasMeta } from "./columnas-meta";
import { BarraOrden, useOrdenMeta } from "./orden-meta";
import { GuiaEnLinea } from "./aviso-tope";
import { InsigniaEstructura, InsigniaEtapa, InsigniaPrioridad, nombreEstado } from "./piezas";
import { textoDeMezcla } from "@/lib/meta-ads/atributos-video";

const NOMBRE: NombreFilas = { singular: "campaña", plural: "campañas" };
const ICONOS: Record<string, IconoComp> = { nombre: ProductoIcon, veredicto: MargenIcon, etapa: EtiquetaIcon, estado: EstadoIcon, estructura: FiltroIcon, puja: FiltroIcon, mercado: TiendaIcon, videos: AnunciosIcon, producto: ProductoIcon, angulo: EtiquetaIcon, cuenta: TiendaIcon, persona: PersonaIcon, meta: EstadoIcon, gasto: MargenIcon, compras: MargenIcon, creada: CalendarioIcon };

// Pantalla ancha: nombre, tipo, las columnas que cada persona elige con «Columnas» (por defecto las de la hoja de Testing y el resultado) y la flecha. Más angosta, las cifras van en una línea debajo del nombre.
const COLUMNAS_CAMPANAS: ClaveColumna[] = PRESETS_COLUMNAS.find((p) => p.id === "testing")!.columnas;

function FilaCampana({ c, alAbrir, colores, columnas }: { c: CampanaVista; alAbrir: () => void; colores: Map<string, string>; columnas: ClaveColumna[] }) {
  const v = veredictoDe(c);
  const punto = v === "pierde" ? "bg-destructive" : v === "deja" ? "bg-success" : "bg-muted-foreground";
  return (
    <button type="button" onClick={alAbrir} style={estiloRejilla(columnas.length, true)} className={`grid w-full cursor-pointer grid-cols-1 gap-x-3 gap-y-1.5 px-4 py-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-foreground xl:[grid-template-columns:var(--columnas-meta)]`}>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-2">
          <span role="img" aria-label={NOMBRE_VEREDICTO[v]} className={`h-2 w-2 shrink-0 rounded-full ${punto}`} />
          <span className="truncate text-sm font-medium">{c.nombre}</span>
        </span>
        <span className="flex min-w-0 items-center gap-1.5">
          <InsigniaPrioridad pendiente={c.pendiente} />
          <span className="min-w-0 truncate text-xs text-muted-foreground">
            {c.mercado ?? c.cuentaNombre}
            {c.videos ? ` · ${c.videos}` : ""}
            {c.persona ? ` · la montó ${c.persona}` : ""}
            {c.creadaEn ? ` · ${c.creadaEn.slice(0, 10)}` : ""}
            {c.activa ? "" : ` · ${nombreEstado(c.estado)}`}
            {c.activa && faltanEtiquetas(c).length > 0 ? ` · falta ${faltanEtiquetas(c).join(" y ")}` : ""}
          </span>
        </span>
        {c.ganancia && "limite" in c.ganancia && (
          <span className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
            {c.ganancia.incumple.length > 0 && <Badge tone="destructive">No cumple reglas</Badge>}
            <span className="tabular-nums">
              Ganancia est. <b className={c.ganancia.cuenta.ganancia < 0 ? "text-destructive" : "text-foreground"}>{conSigno(c.ganancia.cuenta.ganancia)}</b> · utilidad bruta {conSigno(c.ganancia.limite.paraAnuncios)} por venta · entrega {Math.round(c.ganancia.limite.entrega * 100)} %
            </span>
          </span>
        )}
        {c.guiaTope && <GuiaEnLinea guia={c.guiaTope} className="mt-0.5" />}
        {c.angulos.length > 0 && (
          <span className="mt-0.5 flex min-w-0 flex-col gap-0.5">
            <BarraApilada partes={c.angulos.map((a) => ({ nombre: a.angulo, valor: a.videos, color: colores.get(a.angulo) ?? "var(--grafica-5)" }))} alto={6} etiqueta={`Ángulos de sus videos: ${textoDeMezcla(c.angulos)}`} />
            <span className="line-clamp-2 text-xs text-muted-foreground">{textoDeMezcla(c.angulos)}</span>
          </span>
        )}
      </span>
      <span className="flex flex-wrap items-center gap-1">
        <InsigniaEtapa etapa={c.etapa} />
        <InsigniaEstructura estructura={c.estructura} puja={c.puja} />
      </span>
      <CeldasColumnas columnas={columnas} r={c.r} ctx={{ tope: c.tope, etapa: c.etapa, frecuencia: c.frecuencia, confiable: confiable(c.r) }} minimo="xl" />
      <ChevronRightIcon aria-hidden="true" className="hidden h-4 w-4 text-muted-foreground xl:block" />
    </button>
  );
}

/** Todas las campañas con la barra común (buscar, filtrar, agrupar, descargar). Tocar una fila abre su ficha, que queda en la dirección (`?abrir=<id>`). */
export function CampanasLista({ campanas: todas, anuncios, cuentas, productos, escribe, abrirInicial, soloFaltanInicial }: { campanas: CampanaVista[]; anuncios: AnuncioVista[]; cuentas: CuentaVista[]; productos: string[]; escribe: boolean; abrirInicial: string | null; soloFaltanInicial: boolean }) {
  // Desde «N campañas activas sin producto o etapa» llega `?faltan=1`: la lista queda en esas campañas, con un botón para volver a verlas todas.
  const [soloFaltan, setSoloFaltan] = useState(soloFaltanInicial);
  const campanas = soloFaltan ? todas.filter((c) => c.activa && faltanEtiquetas(c).length > 0) : todas;
  const [abierta, setAbierta] = useState<string | null>(() => (abrirInicial && todas.some((c) => c.id === abrirInicial) ? abrirInicial : null));
  const [orden, setOrden] = useState<string[]>([]);
  // Tocar una campaña en el panel de «Cómo van» abre su ficha encima, aunque la lista esté recortada a las que faltan por etiquetar.
  useEffect(() => {
    const abrirDesdeResumen = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (typeof id !== "string") return;
      setSoloFaltan(false);
      setOrden([]);
      setAbierta(id);
    };
    window.addEventListener(EVENTO_ABRIR_CAMPANA, abrirDesdeResumen);
    return () => window.removeEventListener(EVENTO_ABRIR_CAMPANA, abrirDesdeResumen);
  }, []);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (abierta) url.searchParams.set("abrir", abierta);
    else url.searchParams.delete("abrir");
    if (soloFaltan) url.searchParams.set("faltan", "1");
    else url.searchParams.delete("faltan");
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, "", url);
  }, [abierta, soloFaltan]);
  const [columnas, guardarColumnas, restablecerColumnas] = useColumnasMeta("campanas", COLUMNAS_CAMPANAS);
  const colores = useMemo(() => coloresDeAngulos(todas), [todas]);
  const [ordenes, guardarOrdenes] = useOrdenMeta("campanas", CRITERIOS_CAMPANAS, ORDEN_CAMPANAS);
  const ordenadas = ordenarPor(campanas, CRITERIOS_CAMPANAS, ordenes, (c) => c.r.gasto);
  // La ficha se dibuja en `<body>` (portal): con `?abrir=` arranca abierta, así que solo se monta ya en el navegador.
  const enNavegador = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const campana = enNavegador ? campanas.find((c) => c.id === abierta) : undefined;
  const i = campana ? orden.indexOf(campana.id) : -1;
  return (
    <>
      {soloFaltan && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm">
          <p className="m-0 flex items-center gap-2">
            <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-warning" />
            {campanas.length === 0 ? "Ya no hay campañas activas sin producto o etapa." : `${campanas.length} ${campanas.length === 1 ? "campaña activa" : "campañas activas"} sin producto o etapa. Ábrelas y complétalas en su ficha.`}
          </p>
          <button type="button" onClick={() => setSoloFaltan(false)} className="min-h-8 rounded-md border border-border-control bg-card px-3 py-1 text-xs font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground">
            Ver todas
          </button>
        </div>
      )}
      <BarraOrden criterios={CRITERIOS_CAMPANAS} ordenes={ordenes} alCambiar={guardarOrdenes}>
        <SelectorColumnasMeta titulo="Campañas" columnas={columnas} alCambiar={guardarColumnas} alRestablecer={restablecerColumnas} />
      </BarraOrden>
      <ListaDatos
        def={DEF_CAMPANAS}
        filas={ordenadas}
        iconos={ICONOS}
        nombre={NOMBRE}
        claveFila={(c) => c.id}
        variante="filas"
        encabezado={<EncabezadoColumnas nombre="Campaña" extra="Tipo" columnas={columnas} minimo="xl" />}
        formatearTotal={dolares}
        renderFila={(c, enOrden) => (
          <FilaCampana
            c={c}
            colores={colores}
            columnas={columnas}
            alAbrir={() => {
              setOrden(enOrden.map((x) => x.id));
              setAbierta(c.id);
            }}
          />
        )}
        vacio="Todavía no hay campañas leídas. Pulsa «Leer ahora» arriba."
      />
      <FichaCampana
        key={abierta ?? "cerrada"}
        campana={campana}
        colores={colores}
        anuncios={anuncios.filter((a) => a.campanaId === campana?.id)}
        actId={cuentas.find((x) => x.id === campana?.cuentaId)?.actId ?? null}
        productos={productos}
        escribe={escribe}
        alCerrar={() => setAbierta(null)}
        anterior={i > 0 ? () => setAbierta(orden[i - 1]) : undefined}
        siguiente={i >= 0 && i < orden.length - 1 ? () => setAbierta(orden[i + 1]) : undefined}
      />
    </>
  );
}
