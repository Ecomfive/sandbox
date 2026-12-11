"use client";

import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useTransition } from "react";
import { supabase } from "@/lib/supabase/client";
import type { IconoComp } from "@/components/tabla/botones-vista";
import { TablaDatos, type ColumnaTabla } from "@/components/tabla/tabla-datos";
import { claseCifra } from "@/components/af4/estilos-af4";
import { Badge } from "@/components/ui/badge";
import { Campo } from "@/components/ui/campo-ficha";
import { anilloFoco, fieldClass } from "@/components/ui/field";
import { FichaCrear } from "@/components/ui/ficha-crear";
import { Seccion } from "@/components/ui/seccion-ficha";
import { Ventana } from "@/components/ui/ventana";
import { useToast } from "@/components/ui/toast";
import { dinero2, SIN_DATO } from "@/lib/af4/formato";
import { fechaCorta } from "@/lib/af4/fecha";
import { CalendarioIcon, EstadoIcon, MundoIcon, PedidoIcon, PersonaIcon } from "@/lib/nav-icons";
import { ETIQUETA_ESTADO_FIN, DIAS_DEVOLUCION, prefijoDeOrden, venceSugerido, type EstadoFinanciamiento } from "@/lib/finanzas/financiamientos";
import { leerOrdenes } from "@/lib/finanzas/prestamos-grupo";
import type { DefTabla } from "@/lib/tabla/motor";
import type { NombreFilas } from "@/lib/tabla/pie";
import { ConfirmarEnFila } from "../../confirmar-en-fila";
import {
  cambiarPaisFinanciamiento,
  editarFinanciamientosLote,
  type CampoLoteFinanciamiento,
  crearFinanciamiento,
  descartarComprobantePago,
  eliminarPagoFinanciamiento,
  prepararSubidaComprobantePago,
  quitarPagoFinanciamientos,
  registrarPagoFinanciamientos,
  verComprobantePago,
} from "./actions";
import { ImportarClickup, ImportarEstadoCuenta } from "./importar-financiamientos";

/** El pago por lote (PAG-0007) del que sale un pago de una orden: un comprobante que paga varias órdenes. */
export interface LotePago {
  id: string;
  codigo: string;
  fecha: string;
  monto: number;
  nota: string | null;
  comprobante: string | null;
  /** Las otras órdenes que se pagaron con el mismo comprobante. */
  otras: string[];
}

export interface PagoFila {
  id: string;
  pagoId: string | null;
  fecha: string;
  monto: number;
  paisPaga: string | null;
  paisPagaNombre: string | null;
  cruce: number;
  lote: LotePago | null;
}

export interface FilaFinanciamiento {
  clave: string;
  nombre: string;
  ordenes: string[];
  financista: string;
  paisFinanciado: string | null;
  paisFinanciadoNombre: string | null;
  paisPaga: string | null;
  paisPagaNombre: string | null;
  fecha: string;
  vence: string | null;
  inversion: number;
  costo: number;
  porcentaje: number | null;
  retorno: number;
  pagado: number;
  pendiente: number;
  estado: EstadoFinanciamiento;
  cruces: number;
  origen: string;
  pagos: PagoFila[];
}

export type Pais = { codigo: string; nombre: string };
type Opcion = { id: string; nombre: string };

/**
 * El color de cada estado (9 dic 2026, pedido de Hernán: «agregarle colorcito… se ve muy triste»), los mismos tonos que los estados de Compras: verde lo pagado,
 * azul lo pagado en parte, naranja lo pendiente, rojo lo vencido y amarillo lo que falta confirmar quién pagó. Se usa en el título de cada grupo y en la celda.
 */
const COLOR_ESTADO: Record<EstadoFinanciamiento, string> = {
  pagado: "#299764",
  parcial: "#0880EA",
  por_pagar: "#ED5F00",
  vencido: "#CE2C31",
  por_confirmar: "#FFC53D",
};
/** El color por la etiqueta del grupo («Pagado», «Pendiente de pago»…). */
const COLOR_POR_ETIQUETA = new Map(Object.entries(ETIQUETA_ESTADO_FIN).map(([estado, etiqueta]) => [etiqueta, COLOR_ESTADO[estado as EstadoFinanciamiento]]));

function Estado({ estado }: { estado: EstadoFinanciamiento }) {
  return <Badge color={COLOR_ESTADO[estado]}>{ETIQUETA_ESTADO_FIN[estado]}</Badge>;
}

const DEF: DefTabla<FilaFinanciamiento> = {
  clave: "tesoreria-financiamientos",
  campos: [
    { id: "nombre", etiqueta: "Orden", tipo: "texto", valor: (r) => `${r.nombre} ${r.ordenes.join(" ")} ${r.pagos.map((p) => p.lote?.codigo ?? "").join(" ")}` },
    { id: "estado", etiqueta: "Estado", tipo: "seleccion", valores: (r) => [ETIQUETA_ESTADO_FIN[r.estado]], agrupable: true },
    { id: "pais", etiqueta: "País del financiamiento", tipo: "seleccion", valores: (r) => [r.paisFinanciadoNombre ?? "Sin país"], agrupable: true },
    { id: "paga", etiqueta: "País que paga", tipo: "seleccion", valores: (r) => [r.paisPagaNombre ?? "Por confirmar"], agrupable: true },
    { id: "financista", etiqueta: "Financista", tipo: "seleccion", valores: (r) => [r.financista], agrupable: true },
    { id: "anio", etiqueta: "Año", tipo: "seleccion", valores: (r) => [r.fecha.slice(0, 4)], agrupable: true },
  ],
  vistaInicial: { agrupar: "estado" },
};
const NOMBRE: NombreFilas = { singular: "financiamiento", plural: "financiamientos" };
const ICONOS: Record<string, IconoComp> = { nombre: PedidoIcon, estado: EstadoIcon, pais: MundoIcon, paga: MundoIcon, financista: PersonaIcon, anio: CalendarioIcon };
const suma = (filas: FilaFinanciamiento[], f: (r: FilaFinanciamiento) => number) => dinero2(filas.reduce((a, r) => a + f(r), 0));

const COLUMNAS: ColumnaTabla<FilaFinanciamiento, null>[] = [
  { id: "nombre", label: "Orden", ocultable: false, render: (r) => r.nombre },
  { id: "pais", label: "País del financiamiento", ocultable: true, render: (r) => r.paisFinanciadoNombre ?? SIN_DATO },
  { id: "paga", label: "País que paga", ocultable: true, render: (r) =>
      r.paisPagaNombre ?? (
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="size-2 rounded-full bg-warning" />
          Por confirmar
        </span>
      ),
  },
  { id: "fecha", label: "Pago al proveedor", ocultable: true, render: (r) => fechaCorta(r.fecha) },
  { id: "vence", label: "Devolver el", ocultable: true, render: (r) => (r.vence ? fechaCorta(r.vence) : SIN_DATO) },
  { id: "inversion", label: "Inversión", ocultable: true, clase: `text-right ${claseCifra}`, render: (r) => dinero2(r.inversion), total: (f) => suma(f, (r) => r.inversion) },
  { id: "porcentaje", label: "%", ocultable: true, clase: `text-right ${claseCifra}`, render: (r) => (r.porcentaje === null ? SIN_DATO : `${r.porcentaje} %`) },
  { id: "costo", label: "Costo", ocultable: true, clase: `text-right ${claseCifra}`, render: (r) => dinero2(r.costo), total: (f) => suma(f, (r) => r.costo) },
  { id: "retorno", label: "Retorno", ocultable: true, clase: `text-right ${claseCifra}`, render: (r) => dinero2(r.retorno), total: (f) => suma(f, (r) => r.retorno) },
  { id: "pendiente", label: "Pendiente", ocultable: false, clase: `text-right ${claseCifra}`, render: (r) => dinero2(r.pendiente), total: (f) => suma(f, (r) => r.pendiente) },
  { id: "estado", label: "Estado", ocultable: false, render: (r) => <Estado estado={r.estado} /> },
  { id: "pago", label: "Pago", ocultable: true, render: (r) => <CeldaPago fila={r} /> },
  { id: "pagadoCon", label: "Pagado con", ocultable: true, render: (r) => <CeldaPagadoCon fila={r} /> },
  { id: "financista", label: "Financista", ocultable: true, oculta: true, render: (r) => r.financista },
];

function ListaPaises({ id, name, paises, valor, vacio, requerido, alCambiar }: { id: string; name?: string; paises: Pais[]; valor?: string; vacio?: string; requerido?: boolean; alCambiar?: (v: string) => void }) {
  return (
    <select
      id={id}
      name={name}
      required={requerido}
      {...(alCambiar ? { value: valor ?? "", onChange: (e: React.ChangeEvent<HTMLSelectElement>) => alCambiar(e.target.value) } : { defaultValue: valor ?? "" })}
      className={`${fieldClass} w-full`}
    >
      {vacio !== undefined && <option value="">{vacio}</option>}
      {paises.map((p) => (
        <option key={p.codigo} value={p.codigo}>
          {p.nombre}
        </option>
      ))}
    </select>
  );
}

/** El último pago por lote de la orden: código, fecha y monto total del comprobante. */
function ultimoLote(fila: FilaFinanciamiento): LotePago | null {
  for (let i = fila.pagos.length - 1; i >= 0; i--) if (fila.pagos[i].lote) return fila.pagos[i].lote;
  return null;
}

function CeldaPago({ fila }: { fila: FilaFinanciamiento }) {
  const lote = ultimoLote(fila);
  if (lote)
    return (
      <span className="whitespace-nowrap">
        <span className="font-medium">{lote.codigo}</span>
        <span className="block text-xs text-muted-foreground">
          {fechaCorta(lote.fecha)} · <span className={claseCifra}>{dinero2(lote.monto)}</span>
        </span>
      </span>
    );
  const ultimo = fila.pagos.at(-1);
  if (ultimo) return <span className="whitespace-nowrap text-xs text-muted-foreground">{fechaCorta(ultimo.fecha)} · {dinero2(ultimo.monto)}</span>;
  return <>{SIN_DATO}</>;
}

function CeldaPagadoCon({ fila }: { fila: FilaFinanciamiento }) {
  const lote = ultimoLote(fila);
  if (!lote) return <>{SIN_DATO}</>;
  if (!lote.otras.length) return <span className="text-xs text-muted-foreground">Solo esta orden</span>;
  const lista = lote.otras.join(", ");
  return (
    <span className="block max-w-56 truncate text-xs" title={lista}>
      {lote.otras.length} {lote.otras.length === 1 ? "orden" : "órdenes"}: {lista}
    </span>
  );
}

/** Los campos de un financiamiento nuevo: el país sale del código de la orden y la devolución, de la fecha + 70 días. */
function CamposNuevo({ paises, financistas, prefijos, hoy, faltante, invalido }: { paises: Pais[]; financistas: Opcion[]; prefijos: Record<string, string>; hoy: string; faltante: string | null; invalido: (id: string) => true | undefined }) {
  const [ordenes, setOrdenes] = useState("");
  const [paisElegido, setPaisElegido] = useState<string | null>(null);
  const [fecha, setFecha] = useState(hoy);
  const [venceElegido, setVenceElegido] = useState<string | null>(null);
  const paisDetectado = useMemo(() => {
    for (const o of leerOrdenes(ordenes)) {
      const p = prefijoDeOrden(o);
      if (p && prefijos[p]) return prefijos[p];
    }
    return "";
  }, [ordenes, prefijos]);
  const pais = paisElegido ?? paisDetectado;
  const vence = venceElegido ?? venceSugerido(fecha) ?? "";
  const conPais = paises.some((p) => p.codigo === pais) || !pais ? paises : [...paises, { codigo: pais, nombre: pais }];
  return (
    <>
      <Seccion icono={PedidoIcon} titulo="Qué se financió">
        <Campo etiqueta="Financista" id="fin-financista" obligatorio faltante={faltante}>
          <select id="fin-financista" name="financista_id" required defaultValue={financistas[0]?.id ?? ""} className={`${fieldClass} w-full`}>
            {financistas.map((f) => (
              <option key={f.id} value={f.id}>
                {f.nombre}
              </option>
            ))}
          </select>
        </Campo>
        <Campo etiqueta="Órdenes de compra" id="fin-ordenes" obligatorio faltante={faltante}>
          <input
            id="fin-ordenes"
            name="ordenes"
            required
            data-enfocar
            value={ordenes}
            onChange={(e) => setOrdenes(e.target.value)}
            aria-invalid={invalido("fin-ordenes")}
            placeholder="Ej: ECOM03-0016"
            className={`${fieldClass} w-full`}
          />
        </Campo>
        <Campo etiqueta="Inversión (USD)" id="fin-inversion" obligatorio faltante={faltante} mensaje="Debe ser mayor a cero">
          <input id="fin-inversion" name="inversion" type="number" step="0.01" min="0.01" required inputMode="decimal" aria-invalid={invalido("fin-inversion")} placeholder="Ej: 1950.00" className={`${fieldClass} w-full tabular-nums`} />
        </Campo>
        <Campo etiqueta="Porcentaje que cobra" id="fin-pct" obligatorio faltante={faltante}>
          <input id="fin-pct" name="porcentaje" type="number" step="0.01" min="0" max="500" required defaultValue="20" inputMode="decimal" className={`${fieldClass} w-full tabular-nums`} />
        </Campo>
      </Seccion>
      <Seccion icono={MundoIcon} titulo="País">
        <Campo etiqueta="País del financiamiento" id="fin-pais" obligatorio faltante={faltante}>
          <ListaPaises id="fin-pais" name="pais_financiado" paises={conPais} valor={pais} vacio="Elegir" requerido alCambiar={(v) => setPaisElegido(v)} />
        </Campo>
        <p className="text-xs text-muted-foreground">
          {paisElegido === null && paisDetectado ? "Sale del código de la orden; se puede cambiar." : "Se llena solo con el código de la orden (ECOM01 Panamá, ECOM02 México, ECOM03 Costa Rica…)."} Quién lo paga queda «por confirmar» y se elige al registrar el pago.
        </p>
      </Seccion>
      <Seccion icono={CalendarioIcon} titulo="Fechas">
        <Campo etiqueta="Pago al proveedor" id="fin-fecha" obligatorio faltante={faltante}>
          <input id="fin-fecha" name="fecha" type="date" required value={fecha} onChange={(e) => setFecha(e.target.value)} className={`${fieldClass} w-full`} />
        </Campo>
        <Campo etiqueta={`Devolverle el (pago al proveedor + ${DIAS_DEVOLUCION} días)`} id="fin-vence">
          <input id="fin-vence" name="vence" type="date" value={vence} onChange={(e) => setVenceElegido(e.target.value)} className={`${fieldClass} w-full`} />
        </Campo>
      </Seccion>
    </>
  );
}

function NuevoFinanciamiento({ paises, financistas, prefijos, hoy }: { paises: Pais[]; financistas: Opcion[]; prefijos: Record<string, string>; hoy: string }) {
  return (
    <FichaCrear titulo="Nuevo financiamiento" etiquetaBoton="Nuevo financiamiento" etiquetaCrear="Guardar financiamiento" action={crearFinanciamiento} mensajeExito="Financiamiento guardado">
      {({ faltante, invalido }) => <CamposNuevo paises={paises} financistas={financistas} prefijos={prefijos} hoy={hoy} faltante={faltante} invalido={invalido} />}
    </FichaCrear>
  );
}

/** El comprobante de un pago: se abre con un enlace firmado de una hora. */
function VerComprobante({ id, nombre }: { id: string; nombre: string }) {
  const { mostrarToast } = useToast();
  const [pendiente, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pendiente}
      onClick={() =>
        start(async () => {
          const r = await verComprobantePago(id);
          if (r.error || !r.url) return mostrarToast(r.error ?? "No se pudo abrir.", "destructive");
          window.open(r.url, "_blank", "noopener,noreferrer");
        })
      }
      className={`rounded text-xs font-medium underline underline-offset-2 disabled:opacity-50 ${anilloFoco}`}
    >
      {pendiente ? "Abriendo…" : `Ver comprobante (${nombre})`}
    </button>
  );
}

/**
 * Registrar un pago al financista: un solo comprobante paga una o varias órdenes. Al guardarlo, esas órdenes pasan a
 * «Pagado» y, si pagó otro país, queda el préstamo entre países (sin interés).
 */
function PanelPago({ filas, paises, hoy, alCerrar }: { filas: FilaFinanciamiento[]; paises: Pais[]; hoy: string; alCerrar: () => void }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [pendiente, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [fecha, setFecha] = useState(hoy);
  const [pais, setPais] = useState("");
  const [nota, setNota] = useState("");
  const [archivo, setArchivo] = useState<File | null>(null);
  const [montos, setMontos] = useState<Record<string, string>>(() => Object.fromEntries(filas.map((f) => [f.clave, f.pendiente.toFixed(2)])));
  const archivoRef = useRef<HTMLInputElement>(null);
  const total = filas.reduce((a, f) => a + (Number(montos[f.clave]) || 0), 0);
  const paisesDistintos = [...new Set(filas.map((f) => f.paisFinanciado).filter((p): p is string => !!p && p !== pais))];
  const nombre = (c: string) => paises.find((p) => p.codigo === c)?.nombre ?? c;

  async function guardar() {
    setError(null);
    if (!pais) return setError("Elige el país que pagó.");
    let comprobante: { ruta: string; nombre: string } | null = null;
    if (archivo) {
      if (archivo.size > 15 * 1024 * 1024) return setError("El comprobante pesa más de 15 MB.");
      const permiso = await prepararSubidaComprobantePago(archivo.name);
      if ("error" in permiso) return setError(permiso.error);
      const { error: e } = await supabase.storage.from("fin-comprobantes").uploadToSignedUrl(permiso.ruta, permiso.token, archivo, { contentType: archivo.type || "application/octet-stream" });
      if (e) return setError(`No se pudo subir el comprobante: ${e.message}`);
      comprobante = { ruta: permiso.ruta, nombre: archivo.name };
    }
    const r = await registrarPagoFinanciamientos({ fecha, paisPaga: pais, nota, comprobante, lineas: filas.map((f) => ({ clave: f.clave, monto: montos[f.clave] ?? "" })) });
    if (r.error) {
      if (comprobante) await descartarComprobantePago(comprobante.ruta);
      return setError(r.error);
    }
    mostrarToast(`${r.codigo} registrado: ${r.ordenes} ${r.ordenes === 1 ? "orden pagada" : "órdenes pagadas"}`, "success");
    router.refresh();
    alCerrar();
  }

  return (
    <Ventana abierto alCerrar={alCerrar} lado="derecha" ancho="lg" titulo={<span className="text-lg font-semibold">Registrar pago al financista</span>}>
      <form
        className="flex flex-col gap-5 p-5 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          start(guardar);
        }}
      >
        <Seccion icono={PedidoIcon} titulo={`Órdenes que cubre (${filas.length})`}>
          <ul className="divide-y divide-border rounded-md border border-border">
            {filas.map((f) => (
              <li key={f.clave} className="flex flex-wrap items-center gap-3 px-3 py-2">
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{f.nombre}</span>
                  <span className="block text-xs text-muted-foreground">
                    {f.paisFinanciadoNombre ?? "Sin país"} · pendiente {dinero2(f.pendiente)}
                  </span>
                </span>
                <label className="flex items-center gap-2">
                  <span className="sr-only">Monto de {f.nombre}</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max={f.pendiente.toFixed(2)}
                    required
                    inputMode="decimal"
                    value={montos[f.clave] ?? ""}
                    onChange={(e) => setMontos((m) => ({ ...m, [f.clave]: e.target.value }))}
                    className={`${fieldClass} w-32 text-right tabular-nums`}
                  />
                </label>
              </li>
            ))}
          </ul>
          <p className="flex justify-between font-semibold">
            <span>Monto total del pago</span>
            <span className={claseCifra}>{dinero2(total)}</span>
          </p>
        </Seccion>
        <Seccion icono={MundoIcon} titulo="Pago">
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo etiqueta="Fecha del pago" id="lote-fecha" obligatorio>
              <input id="lote-fecha" type="date" required max={hoy} value={fecha} onChange={(e) => setFecha(e.target.value)} className={`${fieldClass} w-full`} />
            </Campo>
            <Campo etiqueta="País que pagó" id="lote-pais" obligatorio>
              <ListaPaises id="lote-pais" paises={paises} valor={pais} vacio="Elegir" requerido alCambiar={setPais} />
            </Campo>
          </div>
          {pais && paisesDistintos.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {nombre(pais)} pagó por {paisesDistintos.map(nombre).join(", ")}: queda como préstamo entre países (sin interés) en Préstamos del grupo › Entre países.
            </p>
          )}
          <Campo etiqueta="Comprobante (imagen o PDF)" id="lote-comprobante">
            <input
              ref={archivoRef}
              id="lote-comprobante"
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif,application/pdf"
              onChange={(e) => setArchivo(e.target.files?.[0] ?? null)}
              className={`${fieldClass} w-full`}
            />
          </Campo>
          <Campo etiqueta="Comentarios" id="lote-nota">
            <textarea id="lote-nota" rows={3} maxLength={1000} value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Ej: Transferencia BAC del 3 dic, ref. 123456" className={`${fieldClass} w-full`} />
          </Campo>
        </Seccion>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={alCerrar} className={`rounded-md border border-border px-4 py-2 ${anilloFoco}`}>
            Cancelar
          </button>
          <button type="submit" disabled={pendiente || !filas.length} className={`rounded-md bg-foreground px-4 py-2 font-medium text-background disabled:opacity-50 ${anilloFoco}`}>
            {pendiente ? "Guardando…" : `Registrar pago de ${dinero2(total)}`}
          </button>
        </div>
      </form>
    </Ventana>
  );
}

function FichaFinanciamiento({ fila, paises, puedeEscribir, alCerrar, alPagar }: { fila: FilaFinanciamiento; paises: Pais[]; puedeEscribir: boolean; alCerrar: () => void; alPagar: () => void }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [pendiente, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [paisFin, setPaisFin] = useState(fila.paisFinanciado ?? "");
  const cambioPais = paisFin !== (fila.paisFinanciado ?? "");

  return (
    <Ventana abierto alCerrar={alCerrar} lado="derecha" ancho="lg" titulo={<span className="text-lg font-semibold">Financiamiento · {fila.nombre}</span>}>
      <div className="flex flex-col gap-5 p-5 text-sm">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3">
          <Dato titulo="Estado">
            <Estado estado={fila.estado} />
          </Dato>
          <Dato titulo="Financista">{fila.financista}</Dato>
          <Dato titulo="Inversión" cifra>
            {dinero2(fila.inversion)}
          </Dato>
          <Dato titulo={`Costo${fila.porcentaje !== null ? ` (${fila.porcentaje} %)` : ""}`} cifra>
            {dinero2(fila.costo)}
          </Dato>
          <Dato titulo="Retorno" cifra>
            {dinero2(fila.retorno)}
          </Dato>
          <Dato titulo="Pendiente" cifra>
            {dinero2(fila.pendiente)}
          </Dato>
          <Dato titulo="Pago al proveedor">{fechaCorta(fila.fecha)}</Dato>
          <Dato titulo="Devolverle el">{fila.vence ? fechaCorta(fila.vence) : SIN_DATO}</Dato>
          <Dato titulo="País que paga">{fila.paisPagaNombre ?? "Por confirmar"}</Dato>
          <div>
            <dt className="text-xs text-muted-foreground">Órdenes de compra</dt>
            <dd>{fila.ordenes.join(", ") || SIN_DATO}</dd>
          </div>
        </dl>
        <p className="text-xs text-muted-foreground">El costo del financista entra solo al costo del producto de cada orden (Costos de producto · financiamiento).</p>

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        <section aria-labelledby="fin-paises" className="flex flex-col gap-2">
          <h3 id="fin-paises" className="text-xs font-semibold">
            País del financiamiento
          </h3>
          <div className="flex flex-wrap items-end gap-3">
            <Campo etiqueta="País de la compra" id="ficha-pais">
              <ListaPaises id="ficha-pais" paises={paises} valor={paisFin} vacio="Elegir" alCambiar={setPaisFin} />
            </Campo>
            {puedeEscribir && cambioPais && (
              <button
                type="button"
                disabled={pendiente || !paisFin}
                onClick={() =>
                  start(async () => {
                    setError(null);
                    const r = await cambiarPaisFinanciamiento(fila.clave, paisFin);
                    if (r.error) return setError(r.error);
                    mostrarToast("País guardado", "success");
                    router.refresh();
                  })
                }
                className={`rounded-md bg-foreground px-3 py-1.5 text-xs font-medium text-background disabled:opacity-50 ${anilloFoco}`}
              >
                {pendiente ? "Guardando…" : "Guardar país"}
              </button>
            )}
          </div>
        </section>

        <section aria-labelledby="fin-pagos" className="flex flex-col gap-2">
          <h3 id="fin-pagos" className="text-xs font-semibold">
            Pagos al financista
          </h3>
          {fila.pagos.length ? (
            <ul className="divide-y divide-border rounded-md border border-border">
              {fila.pagos.map((p) => (
                <li key={p.id} className="flex flex-col gap-1 px-3 py-2">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="w-24 shrink-0 tabular-nums">{fechaCorta(p.fecha)}</span>
                    <span className="min-w-0 flex-1">
                      {p.lote && <span className="font-medium">{p.lote.codigo} · </span>}
                      Pagó {p.paisPagaNombre ?? "—"}
                      {p.cruce > 0 && <span className="block text-xs text-muted-foreground">Préstamo entre países: le cobra {dinero2(p.cruce)} a {fila.paisFinanciadoNombre ?? "el país de la compra"}</span>}
                    </span>
                    <span className={claseCifra}>{dinero2(p.monto)}</span>
                    {puedeEscribir &&
                      (p.lote ? (
                        <ConfirmarEnFila
                          etiqueta="Quitar pago"
                          ariaLabel={`Quitar el pago ${p.lote.codigo}`}
                          confirmar={p.lote.otras.length ? `Sí, quitar ${p.lote.codigo} de las ${p.lote.otras.length + 1} órdenes` : "Sí, quitar el pago"}
                          hecho="Pago quitado"
                          ejecutar={() => quitarPagoFinanciamientos(p.lote!.id)}
                        />
                      ) : (
                        <ConfirmarEnFila etiqueta="Quitar" ariaLabel={`Quitar el pago del ${fechaCorta(p.fecha)}`} hecho="Pago quitado" ejecutar={() => eliminarPagoFinanciamiento(p.id)} />
                      ))}
                  </div>
                  {p.lote && (
                    <div className="flex flex-col gap-1 pl-[6.75rem] text-xs text-muted-foreground">
                      <span>
                        Pago total {dinero2(p.lote.monto)} del {fechaCorta(p.lote.fecha)}
                        {p.lote.otras.length ? ` · también pagó ${p.lote.otras.join(", ")}` : " · solo esta orden"}
                      </span>
                      {p.lote.nota && <span className="whitespace-pre-line text-foreground">{p.lote.nota}</span>}
                      {p.lote.comprobante && <VerComprobante id={p.lote.id} nombre={p.lote.comprobante} />}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">Todavía no tiene pagos.</p>
          )}
        </section>

        {puedeEscribir && fila.pendiente > 0.005 && (
          <div className="flex justify-end">
            <button type="button" onClick={alPagar} className={`rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background ${anilloFoco}`}>
              Registrar pago
            </button>
          </div>
        )}
      </div>
    </Ventana>
  );
}

function Dato({ titulo, cifra, children }: { titulo: string; cifra?: boolean; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{titulo}</dt>
      <dd className={cifra ? `font-semibold ${claseCifra}` : ""}>{children}</dd>
    </div>
  );
}

/** Los datos que se cambian desde la barra, en el orden de las columnas. Lo demás (costo, retorno, pendiente, estado, pagos) sale de estos y de los pagos. */
const CAMPOS_LOTE: { campo: CampoLoteFinanciamiento; etiqueta: string }[] = [
  { campo: "pais", etiqueta: "País del financiamiento" },
  { campo: "paga", etiqueta: "País que paga" },
  { campo: "fecha", etiqueta: "Pago al proveedor" },
  { campo: "vence", etiqueta: "Devolver el" },
  { campo: "porcentaje", etiqueta: "%" },
];
const claseBotonLote = (activo: boolean) =>
  `inline-flex min-h-8 items-center rounded-lg border px-2.5 text-[13px] disabled:opacity-50 ${anilloFoco} ${activo ? "border-primario bg-primario-suave text-primario" : "border-border bg-card hover:bg-muted"}`;

/**
 * La barra de lo marcado, fija abajo mientras se baja por la tabla: cambiar un mismo dato de todos los marcados a la vez (país del financiamiento, país que paga, pago al
 * proveedor, devolver el y %; 11 dic 2026, pedido de Hernán) y registrar un solo pago (un comprobante) para varias órdenes.
 */
function BarraPagar({ marcadas, paises, quitar, alPagar }: { marcadas: FilaFinanciamiento[]; paises: Pais[]; quitar: () => void; alPagar: (claves: string[]) => void }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [pendiente, start] = useTransition();
  const [campo, setCampo] = useState<CampoLoteFinanciamiento | null>(null);
  const [valor, setValor] = useState("");
  const abiertos = marcadas.filter((m) => m.pendiente > 0.005);
  const total = abiertos.reduce((a, m) => a + m.pendiente, 0);
  const etiqueta = CAMPOS_LOTE.find((c) => c.campo === campo)?.etiqueta ?? "";

  function abrir(c: CampoLoteFinanciamiento) {
    setCampo(campo === c ? null : c);
    setValor(c === "porcentaje" ? "20" : "");
  }

  function aplicar() {
    if (!campo) return;
    const c = campo;
    const v = valor;
    start(async () => {
      const r = await editarFinanciamientosLote(
        marcadas.map((m) => m.clave),
        c,
        v,
      );
      if (r.error) {
        mostrarToast(r.error, "destructive");
        return;
      }
      const saltados = r.saltados ?? [];
      const hechos = r.cambiados === 1 ? "1 financiamiento" : `${r.cambiados} financiamientos`;
      mostrarToast(
        saltados.length
          ? `${etiqueta}: ${hechos} cambiados. No se cambiaron ${saltados.length}: ${saltados.slice(0, 2).join(" · ")}${saltados.length > 2 ? "…" : ""}`
          : `Listo: ${etiqueta} en ${hechos}.`,
        saltados.length ? "destructive" : undefined,
      );
      setCampo(null);
      router.refresh();
    });
  }

  const control =
    campo === "pais" || campo === "paga" ? (
      <select value={valor} onChange={(e) => setValor(e.target.value)} aria-label={etiqueta} className={`${fieldClass} min-h-8 py-1 text-[13px]`}>
        <option value="">{campo === "paga" ? "Por confirmar" : "Elegir país"}</option>
        {paises.map((p) => (
          <option key={p.codigo} value={p.codigo}>
            {p.nombre}
          </option>
        ))}
      </select>
    ) : campo === "fecha" || campo === "vence" ? (
      <input type="date" value={valor} onChange={(e) => setValor(e.target.value)} aria-label={etiqueta} className={`${fieldClass} min-h-8 py-1 text-[13px]`} />
    ) : campo === "porcentaje" ? (
      <span className="flex items-center gap-1">
        <input type="number" min={0} max={500} step="0.5" value={valor} onChange={(e) => setValor(e.target.value)} aria-label="Porcentaje" className={`${fieldClass} min-h-8 w-20 py-1 text-[13px]`} />
        <span className="text-muted-foreground">%</span>
      </span>
    ) : null;
  const listo = campo === "paga" || (campo === "porcentaje" ? valor.trim() !== "" : !!valor);

  return (
    <div
      role="region"
      aria-label="Financiamientos marcados"
      aria-busy={pendiente}
      // Por encima de la fila de Total, que también queda pegada abajo.
      className="sticky bottom-16 z-30 mx-auto my-3 flex w-fit max-w-[calc(100%-1.5rem)] flex-col gap-2 rounded-xl border border-border-control bg-card px-3 py-2 text-sm shadow-lg"
    >
      {campo && (
        <div className="flex flex-wrap items-center gap-2 border-b border-border pb-2">
          <span className="font-medium">
            {etiqueta} de los {marcadas.length}:
          </span>
          {control}
          <button type="button" disabled={pendiente || !listo} onClick={aplicar} className={`rounded-md bg-primario px-3 py-1.5 text-[13px] font-medium text-white hover:opacity-90 disabled:opacity-50 ${anilloFoco}`}>
            {pendiente ? "Aplicando…" : "Aplicar"}
          </button>
          <button type="button" disabled={pendiente} onClick={() => setCampo(null)} className={`rounded-md border border-border px-3 py-1.5 text-[13px] hover:bg-muted ${anilloFoco}`}>
            Cancelar
          </button>
          {campo === "paga" && <span className="text-xs text-muted-foreground">Solo en los que aún no tienen pagos.</span>}
          {campo === "porcentaje" && <span className="text-xs text-muted-foreground">El costo pasa a ser inversión × %.</span>}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
        <span role="status" className="mr-1 font-medium tabular-nums">
          {marcadas.length} {marcadas.length === 1 ? "marcado" : "marcados"} · {abiertos.length} con pendiente ({dinero2(total)})
        </span>
        {CAMPOS_LOTE.map((c) => (
          <button key={c.campo} type="button" disabled={pendiente} aria-pressed={campo === c.campo} onClick={() => abrir(c.campo)} className={claseBotonLote(campo === c.campo)}>
            {c.etiqueta}
          </button>
        ))}
        <button
          type="button"
          disabled={!abiertos.length || pendiente}
          onClick={() => alPagar(abiertos.map((m) => m.clave))}
          className={`rounded-md bg-primario px-3 py-1.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50 ${anilloFoco}`}
        >
          Registrar pago de {abiertos.length} {abiertos.length === 1 ? "orden" : "órdenes"}
        </button>
        <button type="button" onClick={quitar} disabled={pendiente} className={`rounded-md border border-border px-3 py-1.5 hover:bg-muted ${anilloFoco}`}>
          Quitar selección
        </button>
      </div>
    </div>
  );
}

export function VistaFinanciamientos({
  filas,
  paises,
  financistas,
  prefijos,
  hoy,
  puedeEscribir,
}: {
  filas: FilaFinanciamiento[];
  paises: Pais[];
  financistas: Opcion[];
  prefijos: Record<string, string>;
  hoy: string;
  puedeEscribir: boolean;
}) {
  const [abierta, setAbierta] = useState<string | null>(null);
  const [aPagar, setAPagar] = useState<string[] | null>(null);
  const fila = useMemo(() => filas.find((f) => f.clave === abierta) ?? null, [filas, abierta]);
  const filasPago = useMemo(() => (aPagar ? filas.filter((f) => aPagar.includes(f.clave) && f.pendiente > 0.005) : []), [filas, aPagar]);
  return (
    <>
      {puedeEscribir && (
        <div className="flex flex-wrap items-center gap-2">
          <ImportarClickup financistas={financistas} />
          <ImportarEstadoCuenta />
        </div>
      )}
      {fila && !aPagar && (
        <FichaFinanciamiento key={fila.clave} fila={fila} paises={paises} puedeEscribir={puedeEscribir} alCerrar={() => setAbierta(null)} alPagar={() => setAPagar([fila.clave])} />
      )}
      {aPagar && filasPago.length > 0 && <PanelPago key={aPagar.join("|")} filas={filasPago} paises={paises} hoy={hoy} alCerrar={() => setAPagar(null)} />}
      <TablaDatos
        def={DEF}
        filas={filas}
        columnas={COLUMNAS}
        contexto={null}
        iconos={ICONOS}
        nombre={NOMBRE}
        claveFila={(r) => r.clave}
        // Al agrupar por estado, cada grupo lleva el color de su estado (como en Compras).
        etiquetaGrupo={(campo, grupo) =>
          campo === "estado" && COLOR_POR_ETIQUETA.has(grupo.clave) ? <Badge color={COLOR_POR_ETIQUETA.get(grupo.clave)}>{grupo.etiqueta}</Badge> : <span className="font-semibold">{grupo.etiqueta}</span>
        }
        accionPrincipal={puedeEscribir && financistas.length ? <NuevoFinanciamiento paises={paises} financistas={financistas} prefijos={prefijos} hoy={hoy} /> : undefined}
        abrirFila={{ etiqueta: (r) => `Ver el financiamiento ${r.nombre}`, alAbrir: (r) => setAbierta(r.clave) }}
        seleccion={
          puedeEscribir
            ? {
                etiqueta: (r) => `Seleccionar el financiamiento ${r.nombre}`,
                barra: (m, quitar) => (
                  <BarraPagar
                    marcadas={m}
                    paises={paises}
                    quitar={quitar}
                    alPagar={(claves) => {
                      quitar();
                      setAPagar(claves);
                    }}
                  />
                ),
              }
            : undefined
        }
        ariaLabel="Financiamientos"
        vacio="Todavía no hay financiamientos. Impórtalos de ClickUp o crea uno con «Nuevo financiamiento»."
      />
    </>
  );
}
