"use client";

import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { anilloFoco } from "@/components/ui/field";
import { CodigosProducto } from "@/components/ui/codigos-producto";
import { MiniaturaFoto } from "@/components/ui/miniatura-foto";
import { Tooltip } from "@/components/ui/tooltip";
import { ChevronRightIcon } from "@/lib/nav-icons";
import { ETIQUETA_PLATAFORMA, textoPlataformas, type Plataforma } from "@/lib/wms/stock-plataformas";
import { ETIQUETA_CLASE_SKU, ETIQUETA_TIPO_SKU, type FilaStock } from "./def-stock";
import { EtiquetasWms, InsigniaWmsDeVariantes } from "@/components/wms/etiquetas-wms";
import { sinRepartirEn } from "./variantes-stock";
import { DESCRIPCION_CUBETA } from "./descripciones-stock";

/** Las columnas de la fila en pantalla ancha; las usa también el encabezado, así que van juntas. */
const COLUMNAS = "lg:grid-cols-[minmax(0,3fr)_repeat(5,minmax(0,1fr))_minmax(0,1.4fr)_1rem]";
const COLUMNAS_PLATAFORMAS = "lg:grid-cols-[minmax(0,2.6fr)_repeat(3,minmax(0,0.9fr))_minmax(0,1.7fr)_repeat(2,minmax(0,0.9fr))_minmax(0,1.2fr)_1rem]";

const entero = (n: number) => n.toLocaleString("es-PA");

/** Lo que está en la bodega pero no se puede vender, con su nombre: solo las cubetas que tienen algo. */
const fueraDeVenta = (f: FilaStock) =>
  [
    { nombre: "Dañado", n: f.danado },
    { nombre: "En inspección", n: f.inspeccion },
    { nombre: "Retenido", n: f.retenido },
    { nombre: "Vencido", n: f.vencido },
  ].filter((c) => c.n !== 0);

/** Una cifra: gris en cero y rojo si el saldo es negativo. Su nombre se ve en pantalla angosta, donde no hay encabezado. */
function Cifra({ nombre, n, apoyo, fuerte = false }: { nombre: string; n: number; apoyo?: ReactNode; fuerte?: boolean }) {
  return (
    <span className="flex min-w-0 flex-col gap-0.5 lg:items-end lg:text-right">
      <span className="text-xs text-muted-foreground lg:sr-only">{nombre}</span>
      <span className={`tabular-nums ${n < 0 ? "font-medium text-destructive" : n === 0 ? "text-muted-foreground" : fuerte ? "text-base font-semibold" : "text-sm"}`}>{entero(n)}</span>
      {apoyo && <span className="min-w-0 max-w-full text-xs text-muted-foreground">{apoyo}</span>}
    </span>
  );
}

export function EncabezadoFilasStock({ conPlataformas = false, plataforma = null }: { conPlataformas?: boolean; plataforma?: Plataforma | null }) {
  const columnas = [
    { nombre: "Disponible", ayuda: DESCRIPCION_CUBETA.disponible },
    { nombre: "Físico", ayuda: DESCRIPCION_CUBETA.fisico },
    { nombre: "Cajas", ayuda: "Cuántas cajas hay guardadas. En la ficha se ve de qué tamaño son y en qué lugar. Si no suman el stock físico, sale aviso." },
    ...(conPlataformas
      ? [
          plataforma
            ? { nombre: `En ${ETIQUETA_PLATAFORMA[plataforma]}`, ayuda: `Lo que hay en ${ETIQUETA_PLATAFORMA[plataforma]} según su última lectura. No se mezcla con el físico de tus bodegas.` }
            : { nombre: "En plataformas", ayuda: "Lo que hay en Dropi, Effi y Drop según su última lectura. No se mezcla con el físico de tus bodegas." },
        ]
      : []),
    { nombre: "Reservado", ayuda: DESCRIPCION_CUBETA.reservado },
    { nombre: "En camino", ayuda: DESCRIPCION_CUBETA.enCamino },
    { nombre: "Fuera de venta", ayuda: "En la bodega pero sin poder venderse: dañado, en inspección, retenido o vencido." },
  ];
  return (
    <div className={`hidden items-center gap-x-4 px-4 py-2.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase lg:grid ${conPlataformas ? COLUMNAS_PLATAFORMAS : COLUMNAS}`}>
      <span>Producto</span>
      {columnas.map((c) => (
        <span key={c.nombre} className="min-w-0 truncate text-right">
          <Tooltip texto={c.ayuda}>
            <span tabIndex={0} className="cursor-help border-b border-dotted border-muted-foreground/60">
              {c.nombre}
            </span>
          </Tooltip>
        </span>
      ))}
      <span aria-hidden="true" />
    </div>
  );
}

/**
 * Un SKU como fila: foto, nombre, SKU y lo que lo distingue, y sus cifras. Toda la fila abre su ficha, donde están el stock por bodega y los movimientos.
 * Un producto con variantes (`f.variantes`) se despliega en vez de abrir su ficha: pulsarlo muestra sus variantes debajo, cada una con su fila y su ficha
 * (el stock se lleva en cada variante, y las cifras del principal son la suma). `hijo` es la fila de una variante dentro de su producto.
 */
export function FilaStockLista({
  f,
  alAbrir,
  alAlternar,
  conPlataformas = false,
  plataforma = null,
  hijo = false,
  grupoColor = false,
  profundo = false,
  abierto,
  bodegaId = null,
}: {
  f: FilaStock;
  /** Abre la ficha del SKU. En un producto con variantes, la abre su nombre (la ficha del principal: su stock general y el de sus variantes bodega por bodega). */
  alAbrir: () => void;
  /** Solo en un producto con variantes: despliega o pliega sus variantes (la flecha de la derecha o cualquier otra parte de la fila). */
  alAlternar?: () => void;
  conPlataformas?: boolean;
  plataforma?: Plataforma | null;
  hijo?: boolean;
  /** La fila de un color dentro de un producto con variantes (suma sus tallas y las despliega, como en el Levantamiento). */
  grupoColor?: boolean;
  /** La variante que está dentro de un color: va más hacia adentro y se llama por lo que la distingue del color («M»). */
  profundo?: boolean;
  /** Solo en un producto con variantes: si está desplegado. */
  abierto?: boolean;
  /** La bodega que se está viendo (el selector o el filtro): «sin repartir» se dice según el stock general de esa bodega. */
  bodegaId?: string | null;
}) {
  const conVariantes = f.variantes.length > 0;
  // El conteo de las variantes (para decir en el principal cuántas ya se contaron y en qué bodega).
  const primeraWms = f.variantes.map((v) => v.wms).find((w) => !!w) ?? null;
  const compuesto = f.tipo === "combo";
  const armables = compuesto && f.fisico !== 0 ? "armables" : undefined;
  const fuera = fueraDeVenta(f);
  const clasesFila = `group grid w-full grid-cols-[minmax(0,1fr)_1rem] items-center gap-x-4 gap-y-3 py-3 pr-4 text-left transition-colors hover:bg-muted/50 ${profundo ? "bg-muted/30 pl-16" : hijo ? "bg-muted/30 pl-10" : "pl-4"} ${conPlataformas ? COLUMNAS_PLATAFORMAS : COLUMNAS}`;
  const identidad = (
    <>
      <span className="shrink-0">
        <MiniaturaFoto url={f.foto} nombre={f.nombre} />
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        {grupoColor ? (
          <span className="truncate text-sm font-medium">{f.nombre}</span>
        ) : conVariantes ? (
          // El nombre del principal es un botón aparte: abre su ficha sin desplegar las variantes (el clic en el resto de la fila las despliega).
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              alAbrir();
            }}
            aria-label={`Abrir la ficha de ${f.nombre}`}
            className={`w-fit max-w-full cursor-pointer truncate rounded-sm text-left text-sm font-medium underline-offset-2 hover:underline ${anilloFoco}`}
          >
            {f.nombre}
          </button>
        ) : (
          <span className="truncate text-sm font-medium">{profundo && f.resto ? f.resto : hijo && f.opciones ? f.opciones : f.nombre}</span>
        )}
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground [overflow-wrap:anywhere]">
          {grupoColor ? (
            <span>
              {f.variantes.length} variante{f.variantes.length === 1 ? "" : "s"} ({f.variantes.map((h) => h.resto || h.opciones).join(", ")})
            </span>
          ) : (
            <>
              <span className="font-mono font-semibold text-foreground">{f.codigo}</span>
              <CodigosProducto numero={f.numero} barras={f.barras} />
              {conVariantes && <Badge tone="neutral">{f.variantes.length} variantes</Badge>}
            </>
          )}
          {!grupoColor && <EtiquetasWms wms={f.wms} />}
          {!grupoColor && conVariantes && (
            <InsigniaWmsDeVariantes variantes={f.variantes} bodega={primeraWms?.bodega ?? ""} />
          )}
          {sinRepartirEn(f, bodegaId) && <Badge tone="neutral">{hijo ? "Sin repartir: sale del general" : "Stock sin repartir"}</Badge>}
          {compuesto && <Badge tone="neutral">{ETIQUETA_TIPO_SKU.combo}</Badge>}
          {f.clase === "test" && <Badge tone="azul">{ETIQUETA_CLASE_SKU.test}</Badge>}
          {f.clase === "inactivo" && <Badge tone="destructive">{ETIQUETA_CLASE_SKU.inactivo}</Badge>}
          {f.clase === "descontinuado" && <Badge tone="neutral">{ETIQUETA_CLASE_SKU.descontinuado}</Badge>}
        </span>
      </span>
    </>
  );
  const cifras = (
    <span className="order-last col-span-2 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-6 lg:order-none lg:contents">
      <Cifra nombre="Disponible" n={f.disponible} fuerte apoyo={armables} />
      <Cifra nombre="Físico" n={f.fisico} apoyo={armables} />
      <Cifra nombre="Cajas" n={f.cajas} apoyo={f.cajas > 0 && f.unidadesEnCajas !== f.fisico ? <span className="text-warning">No cuadra</span> : undefined} />
      {conPlataformas &&
        (plataforma ? (
          <Cifra nombre={`En ${ETIQUETA_PLATAFORMA[plataforma]}`} n={f.plataformas?.[plataforma] ?? 0} />
        ) : (
          <Cifra nombre="En plataformas" n={f.plataformas?.total ?? 0} apoyo={textoPlataformas(f.plataformas) || undefined} />
        ))}
      <Cifra nombre="Reservado" n={f.reservado} />
      <Cifra nombre="En camino" n={f.enCamino} />
      <Cifra
        nombre="Fuera de venta"
        n={f.danado + f.inspeccion + f.retenido + f.vencido}
        apoyo={fuera.length > 0 ? fuera.map((c) => `${c.nombre} ${entero(c.n)}`).join(" · ") : undefined}
      />
    </span>
  );

  // Un producto con variantes: la fila despliega sus variantes (flecha o clic en la fila) y su nombre abre su ficha. No es un botón entero porque no puede llevar otro botón dentro.
  if (conVariantes) {
    return (
      <div className={`cursor-pointer ${clasesFila}`} onClick={alAlternar}>
        <span className="flex min-w-0 items-center gap-3">{identidad}</span>
        {cifras}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            alAlternar?.();
          }}
          aria-label={grupoColor ? `${abierto ? "Cerrar" : "Abrir"} las variantes ${f.nombre}` : `${abierto ? "Cerrar" : "Abrir"} las ${f.variantes.length} variantes de ${f.nombre}`}
          aria-expanded={abierto}
          className={`relative -m-3 cursor-pointer rounded-md p-3 text-muted-foreground lg:order-last ${anilloFoco}`}
        >
          <ChevronRightIcon aria-hidden="true" className={`h-4 w-4 transition-transform ${abierto ? "rotate-90" : ""}`} />
        </button>
      </div>
    );
  }

  return (
    <button type="button" onClick={alAbrir} aria-label={`Abrir el inventario del SKU ${f.codigo}`} className={`cursor-pointer ${clasesFila} ${anilloFoco}`}>
      <span className="flex min-w-0 items-center gap-3">{identidad}</span>
      {cifras}
      <ChevronRightIcon aria-hidden="true" className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 lg:order-last" />
    </button>
  );
}
