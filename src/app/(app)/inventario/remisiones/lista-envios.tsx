"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ContenedorTabla } from "@/components/tabla/contenedor-tabla";
import { claseCeldaColumna, claseEncabezadoColumna, claseFilaEncabezado } from "@/components/tabla/estilos-tabla";
import { Badge } from "@/components/ui/badge";
import { fieldClassSm } from "@/components/ui/field";
import { MiniaturaFoto } from "@/components/ui/miniatura-foto";
import { useToast } from "@/components/ui/toast";
import { Ventana } from "@/components/ui/ventana";
import { anilloFoco } from "@/components/ui/field";
import { formatearFechaHoraCompleta } from "@/lib/formato";
import { CodigosProducto } from "@/components/ui/codigos-producto";
import { agruparRemisiones, type EstadoRemision, type LineaEnviada, type RemisionAgrupada } from "@/lib/wms/remision";
import { recibirEnvioDropi } from "../stock-actions";
import { PedirCorreccion } from "./correcciones";
import { AgregarAremision } from "./agregar-a-remision";
import type { StockPorBodega } from "./nueva-remision";
import type { OpcionSkuMaestro } from "@/components/ui/selector-sku-maestro";

/** Un producto enviado: una línea de una remisión, con su foto y el motivo si llegó distinto. */
export interface FilaEnvio extends LineaEnviada {
  /** La bodega de la que salió (para saber cuánto hay al agregar productos). */
  origenId: string;
  /** El producto (id de `skus_maestros`). */
  skuId: string;
  codigo: string;
  nombre: string;
  foto: string | null;
  /** El N.º y el código de barras del producto. */
  numero: number | null;
  barras: string | null;
  motivo: string | null;
  /** Las cajas que salieron, en palabras (migración 0236). */
  cajas: string | null;
  /** Sale de una plataforma y va a una bodega propia: al confirmar entra al inventario (migración 0364). */
  retiro: boolean;
  /** Un retiro de un producto con vencimiento: pide la fecha al confirmar. */
  pideVencimiento: boolean;
}

/** Anotar lo que el tercero dice que llegó de una remisión: arranca con lo enviado; si cambia, pide el motivo. */
function Recibir({ fila }: { fila: FilaEnvio }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [pendiente, startTransition] = useTransition();
  const [recibida, setRecibida] = useState(String(fila.enviada));
  const [motivo, setMotivo] = useState("");
  const [vencimiento, setVencimiento] = useState("");
  const [error, setError] = useState<string | null>(null);
  const n = Number(recibida);
  const distinta = recibida.trim() !== "" && n !== fila.enviada;
  const conFecha = fila.pideVencimiento && n > 0;
  const valida = recibida.trim() !== "" && Number.isInteger(n) && n >= 0 && (!distinta || motivo.trim() !== "") && (!conFecha || vencimiento !== "");
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <input
          type="number"
          min="0"
          step="1"
          inputMode="numeric"
          aria-label={`Unidades que llegaron de ${fila.codigo}`}
          value={recibida}
          onChange={(e) => setRecibida(e.target.value)}
          disabled={pendiente}
          className={`${fieldClassSm} w-24 text-right tabular-nums`}
        />
        {distinta && (
          <input
            aria-label={`Motivo de la diferencia de ${fila.codigo}`}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            maxLength={500}
            placeholder="Motivo de la diferencia"
            disabled={pendiente}
            className={`${fieldClassSm} w-56`}
          />
        )}
        {conFecha && (
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            Vence
            <input type="date" value={vencimiento} onChange={(e) => setVencimiento(e.target.value)} disabled={pendiente} aria-label={`Vence: fecha de vencimiento de ${fila.codigo}`} className={`${fieldClassSm} w-40`} />
          </label>
        )}
        <button
          type="button"
          disabled={!valida || pendiente}
          onClick={() => {
            setError(null);
            startTransition(async () => {
              const r = await recibirEnvioDropi(fila.id, n, motivo, conFecha ? vencimiento : undefined);
              if (r.error) {
                setError(r.error);
                return;
              }
              const entraron = fila.retiro && n > 0 ? ` · ${n} ${n === 1 ? "entró" : "entraron"} a ${fila.hacia}` : "";
              mostrarToast(`${n === fila.enviada ? "Remisión recibida completa" : `Remisión recibida: llegaron ${n} de ${fila.enviada}`}${entraron}`);
              router.refresh();
            });
          }}
          className="min-h-8 rounded-md bg-foreground px-3 text-xs font-semibold text-background hover:opacity-90 disabled:bg-muted disabled:text-muted-foreground"
        >
          {pendiente ? "Guardando…" : "Confirmar"}
        </button>
      </div>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

const ESTADO: Record<EstadoRemision, { tono: "warning" | "success" | "destructive" | "neutral"; texto: (r: RemisionAgrupada) => string }> = {
  anulada: { tono: "neutral", texto: () => "Anulada" },
  en_camino: { tono: "warning", texto: () => "En camino" },
  parcial: { tono: "warning", texto: (r) => `Faltan ${r.porConfirmar} por confirmar` },
  completa: { tono: "success", texto: () => "Llegó completo" },
  diferencia: { tono: "destructive", texto: (r) => `Con diferencia (${r.diferencia > 0 ? "+" : ""}${r.diferencia})` },
};

const EstadoBadge = ({ r }: { r: RemisionAgrupada }) => <Badge tone={ESTADO[r.estado].tono}>{ESTADO[r.estado].texto(r)}</Badge>;

/** Lo que se imprimió: el papel de la remisión, en otra pestaña. Una línea anterior a las remisiones no tiene papel. */
function VerPapel({ r, grande = false }: { r: RemisionAgrupada; grande?: boolean }) {
  if (!r.remisionId) return <span className="text-xs text-muted-foreground">Sin papel</span>;
  return (
    <a
      href={`/imprimir/remision/${r.remisionId}`}
      target="_blank"
      rel="noreferrer"
      onClick={(e) => e.stopPropagation()}
      className={`inline-flex items-center whitespace-nowrap rounded-md border border-border bg-card font-medium hover:bg-muted ${grande ? "min-h-10 px-4 text-sm" : "min-h-8 px-3 text-xs"} ${anilloFoco}`}
    >
      Ver remisión
    </a>
  );
}

/** La ficha de una remisión: sus datos, el papel y cada producto enviado, con lo que llegó (ahí se confirma). */
function FichaRemision({
  r,
  productos,
  paraRetiro,
  stock,
  puedeEscribir,
  anularDirecto,
  corregirDirecto = false,
  codigoPais,
  conPendiente,
  resueltas,
}: {
  r: RemisionAgrupada<FilaEnvio>;
  productos: OpcionSkuMaestro[];
  paraRetiro: OpcionSkuMaestro[];
  stock: StockPorBodega;
  puedeEscribir: boolean;
  /** Puede anular lo que sigue en camino sin pedir autorización (módulo «Anular remisión», migración 0344). */
  anularDirecto: boolean;
  corregirDirecto?: boolean;
  codigoPais: string;
  conPendiente: Set<string>;
  resueltas: Record<string, string>;
}) {
  return (
    <div className="flex flex-col gap-5 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <EstadoBadge r={r} />
        <VerPapel r={r} grande />
      </div>
      <dl className="m-0 grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
        {[
          ["Salió de", r.desde],
          ["Va a", r.hacia],
          ["Enviada", formatearFechaHoraCompleta(r.enviadoEn, codigoPais)],
          ["Productos", r.productos.toLocaleString("es-PA")],
          ["Unidades enviadas", r.enviadas.toLocaleString("es-PA")],
          ["Unidades que llegaron", r.porConfirmar === r.productos ? "—" : r.recibidas.toLocaleString("es-PA")],
        ].map(([titulo, valor]) => (
          <div key={titulo} className="flex flex-col gap-0.5">
            <dt className="text-xs text-muted-foreground">{titulo}</dt>
            <dd className="m-0 font-medium tabular-nums">{valor}</dd>
          </div>
        ))}
        {r.notas && (
          <div className="col-span-full flex flex-col gap-0.5">
            <dt className="text-xs text-muted-foreground">Notas</dt>
            <dd className="m-0">{r.notas}</dd>
          </div>
        )}
      </dl>
      {r.lineas[0]?.retiro && r.porConfirmar > 0 && <p className="m-0 text-sm">Retiro de plataforma: lo que confirmes entra al inventario de {r.hacia}.</p>}
      {/* Agregar productos (12 nov 2026, pedido de Hernán): solo mientras ninguna línea esté recibida y haya una en camino. Va arriba, antes de los productos (26 dic 2026, pedido de Hernán: Yanixia tenía que bajar cada vez que la remisión crecía). */}
      {puedeEscribir && r.remisionId && !r.lineas.some((l) => l.estado === "recibido") && r.lineas.some((l) => l.estado === "en_camino") && r.lineas[0] && (
        <AgregarAremision
          remisionId={r.remisionId}
          numero={r.numero}
          origenId={r.lineas[0].origenId}
          productos={r.lineas[0].retiro ? paraRetiro : productos}
          retiro={r.lineas[0].retiro}
          stock={stock}
          yaEstan={r.lineas.filter((l) => l.estado !== "anulado").map((l) => l.skuId)}
        />
      )}
      <ContenedorTabla ariaLabel={`Productos de ${r.numero}`}>
        <table className="tabla-datos w-full min-w-[34rem] border-collapse text-sm">
          <thead>
            <tr className={claseFilaEncabezado}>
              <th scope="col" className={claseEncabezadoColumna}>
                Producto
              </th>
              <th scope="col" className={`${claseEncabezadoColumna} text-right`}>
                Enviadas
              </th>
              <th scope="col" className={claseEncabezadoColumna}>
                {r.lineas[0]?.retiro ? "Llegaron a la bodega" : "Llegaron según la bodega"}
              </th>
            </tr>
          </thead>
          <tbody>
            {r.lineas.map((f) => (
              <tr key={f.id} className="border-b border-border align-top last:border-0">
                <td className={claseCeldaColumna}>
                  <span className="flex items-center gap-3">
                    <MiniaturaFoto url={f.foto} nombre={f.nombre} />
                    <span className="min-w-0">
                      <span className="block font-medium">{f.nombre}</span>
                      <span className="block text-xs text-muted-foreground">{f.codigo}</span>
                      <CodigosProducto numero={f.numero} barras={f.barras} className="block" />
                      {f.cajas && <span className="block text-xs text-muted-foreground">{f.cajas}</span>}
                    </span>
                  </span>
                </td>
                <td className={`${claseCeldaColumna} text-right tabular-nums`}>{f.enviada.toLocaleString("es-PA")}</td>
                <td className={claseCeldaColumna}>
                  {f.estado === "en_camino" ? (
                    puedeEscribir ? (
                      <Recibir fila={f} />
                    ) : (
                      <Badge tone="warning">En camino</Badge>
                    )
                  ) : f.estado === "anulado" ? (
                    <Badge tone="neutral">Anulada</Badge>
                  ) : f.recibida === f.enviada ? (
                    <Badge tone="success">Llegó completo</Badge>
                  ) : (
                    <span className="flex flex-col gap-0.5">
                      <Badge tone="destructive">
                        Llegaron {f.recibida} ({(f.recibida ?? 0) - f.enviada})
                      </Badge>
                      {f.motivo && <span className="text-xs text-muted-foreground">{f.motivo}</span>}
                    </span>
                  )}
                  {resueltas[f.id] && <span className="mt-1 block text-xs text-muted-foreground">{resueltas[f.id]}</span>}
                  {conPendiente.has(f.id) ? (
                    <span className="mt-1 block">
                      <Badge tone="warning">Corrección por autorizar</Badge>
                    </span>
                  ) : (
                    puedeEscribir &&
                    f.remisionId &&
                    f.estado !== "anulado" && (
                      <span className="mt-1 block">
                        <PedirCorreccion envioId={f.id} tipo={f.estado === "en_camino" ? "anular" : "recibida"} codigo={f.codigo} enviada={f.enviada} recibida={f.recibida} anularDirecto={anularDirecto} corregirDirecto={corregirDirecto} />
                      </span>
                    )
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ContenedorTabla>
    </div>
  );
}

/**
 * Las remisiones a bodegas externas, una fila por remisión (7 nov 2026, pedido de Hernán): número, fecha, de dónde a dónde, cuántos productos y
 * unidades, cómo van y el papel. Lo que falta por confirmar va arriba. Al tocar una se abre su ficha con los productos, y ahí se confirma lo que llegó.
 */
export function ListaEnvios({
  filas,
  productos,
  paraRetiro,
  stock,
  puedeEscribir,
  anularDirecto,
  corregirDirecto = false,
  codigoPais,
  conPendiente,
  resueltas,
}: {
  filas: FilaEnvio[];
  /** Los productos que se pueden agregar a una remisión y cuánto hay de cada uno en cada bodega. */
  productos: OpcionSkuMaestro[];
  /** Los que se pueden agregar a un retiro de plataforma (todos los que guardan stock). */
  paraRetiro: OpcionSkuMaestro[];
  stock: StockPorBodega;
  puedeEscribir: boolean;
  anularDirecto: boolean;
  corregirDirecto?: boolean;
  codigoPais: string;
  /** Las líneas con una corrección esperando autorización. */
  conPendiente: string[];
  /** La última corrección resuelta de cada línea, como texto. */
  resueltas: Record<string, string>;
}) {
  const remisiones = useMemo(() => agruparRemisiones(filas), [filas]);
  const pendientes = useMemo(() => new Set(conPendiente), [conPendiente]);
  const [abierta, setAbierta] = useState<string | null>(null);
  const elegida = remisiones.find((r) => r.clave === abierta) ?? null;
  const enCamino = remisiones.filter((r) => r.porConfirmar > 0).length;
  const conDiferencia = remisiones.filter((r) => r.estado === "diferencia").length;
  const columnas = ["Remisión", "Fecha", "Salió de", "Va a"];
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm">
        <strong className="tabular-nums">{enCamino}</strong> en camino · <strong className="tabular-nums">{conDiferencia}</strong> llegaron con diferencia
      </p>
      <ContenedorTabla ariaLabel="Remisiones">
        <table className="tabla-datos w-full min-w-[60rem] border-collapse text-sm">
          <thead>
            <tr className={claseFilaEncabezado}>
              {columnas.map((c) => (
                <th key={c} scope="col" className={claseEncabezadoColumna}>
                  {c}
                </th>
              ))}
              <th scope="col" className={`${claseEncabezadoColumna} text-right`}>
                Productos
              </th>
              <th scope="col" className={`${claseEncabezadoColumna} text-right`}>
                Unidades
              </th>
              <th scope="col" className={claseEncabezadoColumna}>
                Estado
              </th>
              <th scope="col" className={claseEncabezadoColumna}>
                Papel
              </th>
            </tr>
          </thead>
          <tbody>
            {remisiones.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-muted-foreground">
                  Todavía no hay remisiones. Crea una con «Nueva remisión» o desde la ficha de un producto en Stock.
                </td>
              </tr>
            )}
            {remisiones.map((r) => (
              <tr key={r.clave} onClick={() => setAbierta(r.clave)} className="cursor-pointer border-b border-border hover:bg-muted/50">
                <td className={claseCeldaColumna}>
                  <button type="button" onClick={() => setAbierta(r.clave)} className={`rounded font-semibold underline-offset-2 hover:underline ${anilloFoco}`}>
                    {r.numero}
                  </button>
                </td>
                <td className={`${claseCeldaColumna} whitespace-nowrap`}>{formatearFechaHoraCompleta(r.enviadoEn, codigoPais)}</td>
                <td className={claseCeldaColumna}>{r.desde}</td>
                <td className={claseCeldaColumna}>{r.hacia}</td>
                <td className={`${claseCeldaColumna} text-right tabular-nums`}>{r.productos.toLocaleString("es-PA")}</td>
                <td className={`${claseCeldaColumna} text-right tabular-nums`}>{r.enviadas.toLocaleString("es-PA")}</td>
                <td className={claseCeldaColumna}>
                  <EstadoBadge r={r} />
                </td>
                <td className={claseCeldaColumna}>
                  <VerPapel r={r} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ContenedorTabla>
      <Ventana abierto={!!elegida} alCerrar={() => setAbierta(null)} titulo={elegida?.numero ?? ""} lado="derecha" ancho="lg">
        {elegida && <FichaRemision r={elegida} productos={productos} paraRetiro={paraRetiro} stock={stock} puedeEscribir={puedeEscribir} anularDirecto={anularDirecto} corregirDirecto={corregirDirecto} codigoPais={codigoPais} conPendiente={pendientes} resueltas={resueltas} />}
      </Ventana>
    </div>
  );
}
