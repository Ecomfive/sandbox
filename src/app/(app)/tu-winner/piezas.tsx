"use client";

import { EnlaceSeleccion } from "./enlace-seleccion";
import { useState, type ReactNode } from "react";
import { TarjetaEmergente } from "@/components/ui/tarjeta-emergente";
import type { DiaDeVentas } from "@/lib/tuwinner/tuwinner";
import type { Ganador } from "./datos";
import { iniciales, n, NOMBRE_PAIS, testBueno, type TestGanador } from "./formato";

// Piezas del panel Tu Winner, iguales a las del boceto aprobado: números, la foto, la línea de ventas por día y las etiquetas de cada ganador.

/** Tu Winner da la foto en miniatura («…_thumb.webp», 300 px); sin «_thumb» está la original (unos 1000 px). */
export const fotoOriginal = (src: string) => src.replace(/_thumb(\.\w+)$/, "$1");

/** La foto original; si no carga, la miniatura. */
function FotoGrande({ src }: { src: string }) {
  const [url, setUrl] = useState(fotoOriginal(src));
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt="" onError={() => url !== src && setUrl(src)} className="max-h-80 max-w-80 rounded-md bg-white object-contain" />;
}

/**
 * La foto en grande al pasar el cursor por encima (3 nov 2026, pedido de Hernán: «como ya se ha hecho en otros apartados», la misma tarjeta flotante de
 * `MiniaturaFoto`), en su tamaño original. Sin foto, lo de adentro tal cual.
 */
export function ConFotoGrande({ src, claseEnvoltura = "", children }: { src: string | null; claseEnvoltura?: string; children: ReactNode }) {
  if (!src) return <>{children}</>;
  return (
    <TarjetaEmergente clase="rounded-lg border border-border bg-card p-1.5 shadow-lg" claseEnvoltura={claseEnvoltura} contenido={<FotoGrande src={src} />}>
      {children}
    </TarjetaEmergente>
  );
}

/** La foto de Tu Winner; si no carga (su servidor a veces falla), las iniciales. Al pasar el cursor se ve en grande. */
export function FotoProducto({ src, nombre }: { src: string | null; nombre: string }) {
  const [rota, setRota] = useState(false);
  const foto = (
    <span className="foto" aria-hidden="true">
      {src && !rota ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" loading="lazy" onError={() => setRota(true)} />
      ) : (
        iniciales(nombre)
      )}
    </span>
  );
  return <ConFotoGrande src={src && !rota ? src : null}>{foto}</ConFotoGrande>;
}

/** La línea de ventas de cada día (área suave, punto en el último día) con los reabastecimientos en verde detrás. */
export function Spark({ dias }: { dias: DiaDeVentas[] }) {
  if (dias.length < 2) return <span className="meta">—</span>;
  const w = 160;
  const h = 34;
  const vals = dias.map((d) => d.ventas);
  const max = Math.max(1, ...vals);
  const paso = w / (vals.length - 1);
  const pts = vals.map((v, i) => [i * paso, h - 4 - (v / max) * (h - 8)] as const);
  const linea = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  const ult = pts[pts.length - 1];
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
      {dias.map((d, i) => (d.reabastecio ? <rect key={d.dia} x={i * paso - 2} y={2} width={4} height={h - 4} rx={2} fill="var(--success)" opacity={0.35} /> : null))}
      <path d={`${linea} L${w},${h} L0,${h} Z`} fill="var(--primario-suave)" />
      <path d={linea} fill="none" stroke="var(--tw-linea)" strokeWidth={1.6} vectorEffect="non-scaling-stroke" />
      <circle cx={ult[0]} cy={ult[1]} r={2.6} fill="var(--tw-linea)" />
    </svg>
  );
}

const PREFIJO_REF = { producto: "En Producto", publicacion: "Lo vendemos", compra: "Comprado", test: "Testeado" } as const;

/** Las etiquetas de un ganador: si es nuestro, si ya lo tenemos (y dónde), privado o no lo tenemos; en cuántos canales; y nuestras ventas. */
const cpaTexto = (t: TestGanador) => (t.cpa !== null ? ` · CPA $${t.cpa.toFixed(2)}` : "");

/** Cómo le fue en nuestro test (14 dic 2026): winner, falló, testeando. Sin test no dice nada (15 dic 2026): lo que ya tenemos cuenta como
 * testeado o comprado, y lo que no tenemos ya dice «No lo tenemos». */
function EtiquetaTest({ g }: { g: Ganador }) {
  const t = g.test;
  if (!t) return null;
  if (testBueno(t)) return <span className="et tenemos">{t.estado === "winner" ? "Test winner" : "Test winner · en Compras"}{cpaTexto(t)}</span>;
  if (t.estado === "fallido" || t.estado === "descartado") return <span className="et alerta">Test {t.estado === "fallido" ? "falló" : "descartado"}{cpaTexto(t)}</span>;
  return <span className="et canal">{t.estado === "testeando" ? "Testeando" : `Test ${t.estado.replace(/_/g, " ")}`}</span>;
}

export function EtiquetasGanador({ g }: { g: Ganador }) {
  const pais = NOMBRE_PAIS[g.pais];
  let principal: React.ReactNode;
  if (g.estado === "nuestro") principal = <span className="et nuestro">Nuestro{g.etiqueta ? ` · ${g.etiqueta}` : ""}</span>;
  else if (g.estado === "tenemos")
    principal = (
      <span className="et tenemos" title={g.etiqueta ?? undefined}>
        {/* Comprado manda (24 dic 2026, Hernán): si ya se trajo, se dice aunque hoy no tenga stock. */}
        {g.comprado ? "Ya comprado" : PREFIJO_REF[g.tipoRef ?? "producto"]}
        {g.etiqueta ? ` · ${g.etiqueta.split(" · ")[0].replace(/^SKU /, "")}` : ""}
      </span>
    );
  else if (g.estado === "privado") principal = <span className="et canal">Privado del proveedor</span>;
  else if (g.pareceA) principal = <span className="et canal">Por revisar</span>;
  else principal = <span className="et no">No lo tenemos</span>;
  let comparar: React.ReactNode = null;
  if (g.estado === "nuestro" && g.nos) comparar = <div className="comparar">Nosotros: {n(g.nos.ventas)} ventas esta semana</div>;
  else if (g.nos && g.nos.pubs === 0) comparar = <div className="comparar">Sin publicación nuestra en {pais}</div>;
  else if (g.nos && g.nos.ventas === 0)
    comparar = (
      <div className="comparar">
        Nosotros: <b>0 ventas</b> esta semana con {g.nos.pubs} {g.nos.pubs === 1 ? "publicación" : "publicaciones"}
      </div>
    );
  else if (g.nos) comparar = <div className="comparar">Nosotros: {n(g.nos.ventas)} ventas esta semana</div>;
  return (
    <>
      <div className="etiquetas">
        {principal}
        <EtiquetaTest g={g} />
        {g.canales >= 3 && <span className="et canal">En {g.canales} canales</span>}
        {g.enSeleccion && <EnlaceSeleccion codigo={g.enSeleccion} pais={g.pais} />}
      </div>
      {g.fotoDice && <div className="comparar">En la foto dice: {g.fotoDice}</div>}
      {g.pareceA && <div className="comparar">Se parece a lo nuestro: {g.pareceA}. Revísalo antes de mandarlo.</div>}
      {comparar}
    </>
  );
}
