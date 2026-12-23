"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ContenedorTabla } from "@/components/tabla/contenedor-tabla";
import { claseCeldaColumna, claseEncabezadoColumna, claseFilaEncabezado } from "@/components/tabla/estilos-tabla";
import { Badge } from "@/components/ui/badge";
import { Campo } from "@/components/ui/campo-ficha";
import { CodigosProducto } from "@/components/ui/codigos-producto";
import { anilloFoco, fieldClass, fieldClassSm } from "@/components/ui/field";
import { FechaHora } from "@/components/ui/fecha-hora";
import { FichaCrear } from "@/components/ui/ficha-crear";
import { MiniaturaFoto } from "@/components/ui/miniatura-foto";
import { Seccion } from "@/components/ui/seccion-ficha";
import { useToast } from "@/components/ui/toast";
import { formatearFecha } from "@/lib/formato";
import { BuscarIcon, InventarioIcon } from "@/lib/nav-icons";
import { MOTIVOS, MOTIVO_CORTO, esMotivo, motivosPara, numeroDiferencia } from "@/lib/wms/diferencias";
import { textoCodigos } from "@/lib/wms/codigos-producto";
import { DIAS_RECIBIDAS, MAX_MOTIVO } from "@/lib/wms/recepcion-correccion";
import { corregirRecepcion } from "./actions";

export interface CorreccionVista {
  id: string;
  antes: number;
  despues: number;
  sinInventario: boolean;
  motivo: string;
  por: string | null;
  en: string;
}

export interface DiferenciaVista {
  numero: number;
  motivo: string;
  unidades: number;
}

export interface LineaRecibida {
  id: string;
  compraId: string;
  compraCodigo: string;
  compraNombre: string;
  codigo: string;
  nombre: string;
  foto: string | null;
  numero: number | null;
  barras: string | null;
  pedida: number;
  recibida: number;
  fecha: string | null;
  /** La bodega donde entró, o `null` si se marcó «ya estaba contada» (no sumó al inventario). */
  bodega: string | null;
  yaContada: boolean;
  nota: string | null;
  manejaVencimiento: boolean;
  /** Lo que se anotó de esa línea en Mermas y reclamos al recibirla. */
  diferencias: DiferenciaVista[];
  /** Las correcciones, la más reciente primero. */
  correcciones: CorreccionVista[];
}

const sinAcentos = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const entero = (n: number) => n.toLocaleString("es-PA");
const POR_TANDA = 150;

/** Lo que cambia al dejar esa cantidad, dicho en una línea. */
function efectoDeCorregir(l: LineaRecibida, nueva: number): string {
  const delta = nueva - l.recibida;
  if (l.yaContada) return "No se toca el inventario: esta línea ya estaba contada.";
  return `El inventario de ${l.bodega} ${delta > 0 ? "sube" : "baja"} ${entero(Math.abs(delta))} u.`;
}

/** Los campos de la ficha de corrección. Va aparte para guardar lo que se escribe: la cantidad decide si hace falta decir por qué no cuadra con lo pedido. */
function CamposCorreccion({ l, faltante, invalido }: { l: LineaRecibida; faltante: string | null; invalido: (id: string) => true | undefined }) {
  const [cantidad, setCantidad] = useState("");
  const nueva = cantidad.trim() === "" ? null : Number(cantidad);
  const valida = nueva !== null && Number.isInteger(nueva) && nueva >= 0 && nueva !== l.recibida;
  const dif = valida ? nueva - l.pedida : 0;
  const pideMotivoDif = valida && dif !== 0 && !l.yaContada;
  const [motivoDif, setMotivoDif] = useState("");
  const motivoVale = esMotivo(motivoDif) && motivosPara(dif).includes(motivoDif);
  return (
    <>
      <Seccion icono={InventarioIcon} titulo="Lo recibido">
        <dl className="m-0 grid grid-cols-3 gap-2 text-sm">
          <div>
            <dt className="text-xs text-muted-foreground">Pedidas</dt>
            <dd className="m-0 font-medium tabular-nums">{entero(l.pedida)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Recibidas hoy</dt>
            <dd className="m-0 font-medium tabular-nums">{entero(l.recibida)}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-muted-foreground">Bodega</dt>
            <dd className="m-0 truncate font-medium">{l.bodega ?? "Ya contada"}</dd>
          </div>
        </dl>
        <Campo etiqueta="Cantidad correcta que llegó" id="campo-cantidad-corregir" obligatorio faltante={faltante}>
          <input
            id="campo-cantidad-corregir"
            name="cantidad"
            type="number"
            min="0"
            step="1"
            inputMode="numeric"
            required
            data-enfocar
            value={cantidad}
            onChange={(e) => setCantidad(e.target.value)}
            aria-invalid={invalido("campo-cantidad-corregir")}
            placeholder="Ej: 100"
            className={`${fieldClass} w-full tabular-nums`}
          />
        </Campo>
        {valida && (
          <p role="status" className="m-0 text-sm font-medium">
            {efectoDeCorregir(l, nueva)}
          </p>
        )}
        {nueva !== null && nueva === l.recibida && (
          <p role="status" className="m-0 text-sm text-warning">
            Esa ya es la cantidad recibida.
          </p>
        )}
        {pideMotivoDif && (
          <>
            <Campo etiqueta="Por qué no cuadra con lo pedido" id="campo-motivo-dif-corregir" obligatorio faltante={faltante}>
              <select
                id="campo-motivo-dif-corregir"
                name="motivo_dif"
                required
                value={motivoDif}
                onChange={(e) => setMotivoDif(e.target.value)}
                aria-invalid={invalido("campo-motivo-dif-corregir")}
                className={`${fieldClass} w-full`}
              >
                <option value="">Elige un motivo</option>
                {MOTIVOS.filter((m) => motivosPara(dif).includes(m.id)).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.etiqueta}
                  </option>
                ))}
              </select>
            </Campo>
            {motivoVale && motivoDif === "cambiado" && (
              <Campo etiqueta="Qué llegó en su lugar" id="campo-nota-dif-corregir" obligatorio faltante={faltante}>
                <input id="campo-nota-dif-corregir" name="nota" required maxLength={300} aria-invalid={invalido("campo-nota-dif-corregir")} className={`${fieldClass} w-full`} />
              </Campo>
            )}
          </>
        )}
      </Seccion>
      <Seccion icono={InventarioIcon} titulo="Por qué se corrige">
        <Campo etiqueta="Motivo de la corrección" id="campo-motivo-corregir" obligatorio faltante={faltante}>
          <textarea
            id="campo-motivo-corregir"
            name="motivo"
            required
            rows={3}
            minLength={3}
            maxLength={MAX_MOTIVO}
            aria-invalid={invalido("campo-motivo-corregir")}
            placeholder="Ej: Se escribieron 1000 en vez de 100"
            className={`${fieldClass} w-full resize-y`}
          />
        </Campo>
      </Seccion>
    </>
  );
}

function Corregir({ l }: { l: LineaRecibida }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const accion = async (datos: FormData): Promise<{ error?: string }> => {
    const r = await corregirRecepcion(l.id, datos.get("cantidad"), datos.get("motivo"), { motivoDif: datos.get("motivo_dif"), nota: datos.get("nota") });
    if (r.error) return { error: r.error };
    if (r.aviso) mostrarToast(r.aviso, "destructive");
    mostrarToast(`${l.codigo}: de ${entero(r.antes ?? 0)} a ${entero(r.despues ?? 0)} u.${r.avisados ? ` Se avisó a ${r.avisados} ${r.avisados === 1 ? "persona" : "personas"}.` : ""}`);
    return {};
  };
  return (
    <FichaCrear
      titulo={`Corregir ${l.codigo}`}
      etiquetaCrear="Guardar corrección"
      mensajeExito="Recepción corregida"
      action={accion}
      alGuardar={() => router.refresh()}
      boton={(abrir) => (
        <button type="button" onClick={abrir} aria-label={`Corregir lo recibido de ${l.codigo} en ${l.compraCodigo}`} className={`min-h-10 rounded-md border border-border-control px-3 text-sm font-medium hover:bg-muted ${anilloFoco}`}>
          Corregir
        </button>
      )}
    >
      {({ faltante, invalido }) => <CamposCorreccion l={l} faltante={faltante} invalido={invalido} />}
    </FichaCrear>
  );
}

/**
 * Recepción › Recibidas (22 dic 2026, pedido de Dinora vía Jhokser): lo recibido de los últimos `DIAS_RECIBIDAS` días, con lo pedido, la bodega, lo anotado en Mermas y reclamos y las correcciones
 * (qué había, qué quedó, quién, cuándo y por qué) para que María José y Francis lo vean directo. Quien lleva el inventario corrige una cantidad mal escrita con «Corregir» (migración 1073).
 */
export function Recibidas({ lineas, puedeEscribir, sinMigracion, hayMas, buscarInicial = "" }: { lineas: LineaRecibida[]; puedeEscribir: boolean; sinMigracion: boolean; hayMas: boolean; buscarInicial?: string }) {
  const [buscar, setBuscar] = useState(buscarInicial);
  const [soloCorregidas, setSoloCorregidas] = useState(false);
  const [mostrar, setMostrar] = useState(POR_TANDA);
  const corregidas = useMemo(() => lineas.filter((l) => l.correcciones.length > 0).length, [lineas]);
  const visibles = useMemo(() => {
    const q = sinAcentos(buscar.trim());
    return lineas.filter((l) => (!soloCorregidas || l.correcciones.length > 0) && (!q || sinAcentos(`${l.compraCodigo} ${l.compraNombre} ${l.codigo} ${l.nombre} ${textoCodigos(l)}`).includes(q)));
  }, [lineas, buscar, soloCorregidas]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-card p-4">
        <label className="flex flex-col gap-1">
          <span className="text-xs font-semibold text-muted-foreground">Buscar</span>
          <span className="relative">
            <BuscarIcon className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input type="search" value={buscar} onChange={(e) => { setBuscar(e.target.value); setMostrar(POR_TANDA); }} placeholder="Compra o producto" className={`${fieldClassSm} w-64 pl-8`} />
          </span>
        </label>
        <button
          type="button"
          aria-pressed={soloCorregidas}
          onClick={() => { setSoloCorregidas((v) => !v); setMostrar(POR_TANDA); }}
          className={`min-h-10 rounded-md border px-3 text-sm font-medium ${anilloFoco} ${soloCorregidas ? "border-transparent bg-foreground text-background" : "border-border-control bg-card hover:bg-muted"}`}
        >
          Solo corregidas ({corregidas})
        </button>
        <p className="m-0 text-xs text-muted-foreground">
          Recibido en los últimos {DIAS_RECIBIDAS} días · {entero(visibles.length)} {visibles.length === 1 ? "producto" : "productos"}
        </p>
      </div>
      {sinMigracion && (
        <p role="alert" className="m-0 rounded-lg border border-border bg-card px-4 py-3 text-sm text-warning">
          Falta correr la migración 1073 en Supabase para corregir lo recibido y ver las correcciones.
        </p>
      )}
      <ContenedorTabla ariaLabel="Productos recibidos">
        <table className="tabla-datos w-full min-w-[60rem] border-collapse text-sm">
          <thead>
            <tr className={claseFilaEncabezado}>
              <th scope="col" className={claseEncabezadoColumna}>Compra</th>
              <th scope="col" className={claseEncabezadoColumna}>Producto</th>
              <th scope="col" className={`${claseEncabezadoColumna} text-right`}>Pedidas</th>
              <th scope="col" className={`${claseEncabezadoColumna} text-right`}>Recibidas</th>
              <th scope="col" className={claseEncabezadoColumna}>Bodega</th>
              <th scope="col" className={claseEncabezadoColumna}>Detalle</th>
              {puedeEscribir && !sinMigracion && <th scope="col" className={claseEncabezadoColumna}><span className="sr-only">Corregir</span></th>}
            </tr>
          </thead>
          <tbody>
            {visibles.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-sm text-muted-foreground">
                  {lineas.length ? "Nada coincide." : `No se ha recibido nada en los últimos ${DIAS_RECIBIDAS} días.`}
                </td>
              </tr>
            )}
            {visibles.slice(0, mostrar).map((l) => {
              const dif = l.recibida - l.pedida;
              return (
                <tr key={l.id} className="border-b border-border align-top">
                  <td className={claseCeldaColumna}>
                    <span className="block font-medium">{l.compraCodigo}</span>
                    <span className="block text-xs text-muted-foreground">{l.fecha ? formatearFecha(l.fecha) : "Sin fecha"}</span>
                  </td>
                  <td className={claseCeldaColumna}>
                    <div className="flex items-start gap-2">
                      <MiniaturaFoto url={l.foto} nombre={l.nombre} />
                      <span className="min-w-0">
                        <span className="block font-medium">{l.nombre}</span>
                        <span className="block text-xs text-muted-foreground">{l.codigo}</span>
                        <CodigosProducto numero={l.numero} barras={l.barras} className="block" />
                      </span>
                    </div>
                  </td>
                  <td className={`${claseCeldaColumna} text-right tabular-nums`}>{entero(l.pedida)}</td>
                  <td className={`${claseCeldaColumna} text-right`}>
                    <span className="block font-semibold tabular-nums">{entero(l.recibida)}</span>
                    {dif === 0 ? <span className="block text-xs text-success">Cuadra</span> : <span className={`block text-xs font-semibold tabular-nums ${dif > 0 ? "text-success" : "text-destructive"}`}>{dif > 0 ? `+${entero(dif)}` : `Faltan ${entero(-dif)}`}</span>}
                  </td>
                  <td className={claseCeldaColumna}>{l.bodega ?? <span className="text-xs text-muted-foreground">Ya estaba contada (no sumó)</span>}</td>
                  <td className={claseCeldaColumna}>
                    <div className="flex flex-col gap-1.5">
                      {l.correcciones.length > 0 && (
                        <span>
                          <Badge tone="warning">Corregida{l.correcciones.length > 1 ? ` · ${l.correcciones.length} veces` : ""}</Badge>
                        </span>
                      )}
                      {l.diferencias.length > 0 && (
                        <span className="flex flex-wrap gap-1">
                          {l.diferencias.map((d) => (
                            <Badge key={d.numero} tone="neutral">
                              {MOTIVO_CORTO[esMotivo(d.motivo) ? d.motivo : "otro"]} {entero(d.unidades)} · {numeroDiferencia(d.numero)}
                            </Badge>
                          ))}
                        </span>
                      )}
                      {l.nota && <span className="text-xs text-muted-foreground">{l.nota}</span>}
                      {l.correcciones.map((c) => (
                        <p key={c.id} className="m-0 rounded-md bg-muted px-2 py-1.5 text-xs">
                          <strong className="tabular-nums">
                            {entero(c.antes)} → {entero(c.despues)} u.
                          </strong>
                          {c.sinInventario && <span className="text-muted-foreground"> · sin tocar el inventario</span>}
                          <span className="block text-muted-foreground">
                            {c.por ?? "Alguien"} · <FechaHora iso={c.en} />
                          </span>
                          <span className="block">{c.motivo}</span>
                        </p>
                      ))}
                    </div>
                  </td>
                  {puedeEscribir && !sinMigracion && (
                    <td className={claseCeldaColumna}>
                      <Corregir l={l} />
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </ContenedorTabla>
      {visibles.length > mostrar && (
        <button type="button" onClick={() => setMostrar((n) => n + POR_TANDA)} className={`mx-auto min-h-10 rounded-md border border-border-control px-4 text-sm font-medium hover:bg-muted ${anilloFoco}`}>
          Ver {entero(Math.min(POR_TANDA, visibles.length - mostrar))} más
        </button>
      )}
      {hayMas && <p className="m-0 text-center text-xs text-muted-foreground">Salen las {entero(lineas.length)} recepciones más recientes.</p>}
    </div>
  );
}
