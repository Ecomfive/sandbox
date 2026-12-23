"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { anilloFoco, fieldClassSm } from "@/components/ui/field";
import { FotoAmpliable } from "@/components/ui/foto-ampliable";
import { useToast } from "@/components/ui/toast";
import { MAX_BYTES_ADJUNTO } from "@/lib/compras/adjuntos";
import { clavePago, cortoQuienPaga, esPagoFinanzas, opcionesQuienPaga, totalDePagos } from "@/lib/compras/pagos-finanzas";
import { AdjuntoIcon, CerrarIcon, DescargarIcon } from "@/lib/nav-icons";
import { supabase } from "@/lib/supabase/client";
import { adjuntarComprobantePago, adjuntarFacturaCompra, deshacerPagoFinanzas, editarPagoFinanzas, marcarPagadosFinanzas, prepararSubidaComprobante, prepararSubidaFactura } from "./actions";
import type { FilaPago, FilaPagado, PagoComprobante, PanelPagos } from "./datos";
import { useListasEspacio } from "@/components/espacio-contexto";

type Vista = "primeros" | "recibida" | "pagados";

const dinero = (n: number | null) => (n === null ? "—" : `$${n.toLocaleString("es-PA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const dia = (d: string | null) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString("es-PA", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "—");
const claseQuien = (activa: boolean) =>
  `inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium ${anilloFoco} ${activa ? "border-primario bg-primario-suave text-primario" : "border-border bg-card text-foreground-soft hover:bg-muted"}`;
const claseSecundario = `inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border bg-card px-3 text-xs font-medium hover:bg-muted disabled:opacity-50 ${anilloFoco}`;
const TIPOS_COMPROBANTE = ["image/jpeg", "image/png", "image/webp", "application/pdf"];

/** Revisa en el navegador el archivo elegido (el servidor vuelve a revisar el contenido). null si está bien. */
function motivoComprobante(f: File): string | null {
  if (!TIPOS_COMPROBANTE.includes(f.type) && !/\.pdf$/i.test(f.name)) return "El comprobante tiene que ser una imagen (foto o captura) o un PDF.";
  if (f.size <= 0) return "El archivo está vacío.";
  if (f.size > MAX_BYTES_ADJUNTO) return "El comprobante pesa más de 25 MB.";
  return null;
}

/** Sube el comprobante al almacenamiento privado con un permiso firmado; devuelve su ruta para guardarlo con el pago. */
async function subirComprobante(f: File): Promise<{ ruta: string; nombre: string } | { error: string }> {
  const nombre = f.name || (f.type === "application/pdf" ? "comprobante.pdf" : "comprobante.png");
  const permiso = await prepararSubidaComprobante(nombre);
  if ("error" in permiso) return permiso;
  const { error } = await supabase.storage.from("wms-compras").uploadToSignedUrl(permiso.ruta, permiso.token, f, { contentType: f.type || "application/octet-stream" });
  if (error) return { error: "No se pudo subir el comprobante." };
  return { ruta: permiso.ruta, nombre };
}

/** El botón que abre el selector de archivos para el comprobante (imagen o PDF). */
function ElegirComprobante({ alElegir, texto, deshabilitado, etiqueta = "Elegir el comprobante de pago" }: { alElegir: (f: File) => void; texto: string; deshabilitado?: boolean; etiqueta?: string }) {
  const entrada = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={entrada}
        type="file"
        accept="image/jpeg,image/png,image/webp,application/pdf,.pdf"
        aria-label={etiqueta}
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) alElegir(f);
        }}
      />
      <button type="button" disabled={deshabilitado} onClick={() => entrada.current?.click()} className={claseSecundario}>
        <AdjuntoIcon className="h-3.5 w-3.5" />
        {texto}
      </button>
    </>
  );
}

const claseVista = (activa: boolean) =>
  `inline-flex min-h-10 items-center gap-2 rounded-lg border px-3.5 text-sm font-medium ${anilloFoco} ${activa ? "border-primario bg-primario-suave text-primario" : "border-border bg-card text-foreground-soft hover:bg-muted"}`;

/**
 * Compras › Pagos asignados (5 dic 2026, pedido de Hernán): lo que Francis le asignó a Finanzas (Panamá, México o Costa Rica desde el 9 dic 2026), en una lista y no compra por compra, separada en «Primeros pagos» (de la mercancía en
 * producción o en camino) y «Mercancía recibida» (el segundo pago de lo que ya llegó a bodega). Se eligen uno o varios y «Marcar pagado» con el día; lo pagado pasa a «Pagados», donde se puede
 * deshacer. Arriba se elige de quién de Finanzas ver (todas, PA, MX o CR). Un solo tono, compacto.
 * Desde el 9 dic 2026 (pedido de Hernán), lo marcado de una vez es UN pago con su comprobante: en «Pagados» se ve agrupado, con las órdenes que cubrió.
 * Desde el 19 dic 2026 (pedido de Hernán) arriba están todas las opciones de «Quién paga» (financiamiento, préstamo, tarjeta…): lo que no paga Finanzas se ve y
 * se filtra, pero no se marca pagado aquí.
 */
export function VistaPagos({ panel: completo }: { panel: PanelPagos }) {
  const { principal } = useListasEspacio();
  const [quien, setQuien] = useState<string>("todas");
  const deQuien = <T extends FilaPago>(filas: T[]) => (quien === "todas" ? filas : filas.filter((f) => f.quien === quien));
  const panel = { ...completo, primeros: deQuien(completo.primeros), recibida: deQuien(completo.recibida), pagados: deQuien(completo.pagados) };
  const [vista, setVista] = useState<Vista>(completo.primeros.length === 0 && completo.recibida.length > 0 ? "recibida" : "primeros");
  const tPrimeros = totalDePagos(panel.primeros);
  const tRecibida = totalDePagos(panel.recibida);
  const pendientesDe = (valor: string) => [...completo.primeros, ...completo.recibida].filter((f) => valor === "todas" || f.quien === valor).length;
  const resumen = (n: number, t: { total: number }) => `${n}${panel.verMontos && n > 0 ? ` · ${dinero(t.total)}` : ""}`;

  return (
    <div className="flex flex-col gap-4">
      <nav aria-label="Quién paga" className="flex flex-wrap gap-1.5">
        {[{ valor: "todas", corto: "Todas" }, ...opcionesQuienPaga(principal)].map((q) => (
          <button key={q.valor} type="button" onClick={() => setQuien(q.valor)} aria-pressed={quien === q.valor} className={claseQuien(quien === q.valor)}>
            {"etiqueta" in q ? q.etiqueta : q.corto} <span className="tabular-nums text-muted-foreground">{pendientesDe(q.valor)}</span>
          </button>
        ))}
      </nav>
      <nav aria-label="Qué pagos ver" className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setVista("primeros")} aria-pressed={vista === "primeros"} className={claseVista(vista === "primeros")}>
          Primeros pagos <span className="tabular-nums">({resumen(panel.primeros.length, tPrimeros)})</span>
        </button>
        <button type="button" onClick={() => setVista("recibida")} aria-pressed={vista === "recibida"} className={claseVista(vista === "recibida")}>
          Mercancía recibida <span className="tabular-nums">({resumen(panel.recibida.length, tRecibida)})</span>
        </button>
        <button type="button" onClick={() => setVista("pagados")} aria-pressed={vista === "pagados"} className={claseVista(vista === "pagados")}>
          Pagados <span className="tabular-nums">({panel.pagados.length})</span>
        </button>
      </nav>
      <p className="m-0 text-sm text-muted-foreground">
        {vista === "primeros"
          ? "El primer pago de las compras según quién lo paga (mercancía en producción o en camino)."
          : vista === "recibida"
            ? "El segundo pago de lo que ya llegó a bodega, según quién lo paga."
            : "Lo marcado pagado en los últimos 60 días, agrupado por pago: las órdenes que se pagaron juntas y su comprobante."}
        {vista !== "pagados" && quien !== "todas" && !esPagoFinanzas(quien) && " Estos pagos no los hace Finanzas: se ven aquí para seguirlos, pero no se marcan pagados."}
      </p>
      {vista === "pagados" ? (
        <ListaPagados
          filas={panel.pagados}
          comprobantes={completo.comprobantes}
          verMontos={panel.verMontos}
          puedeMarcar={panel.puedeMarcar && !completo.sinComprobantes}
          puedeFacturar={panel.puedeMarcar && !completo.sinFacturas}
          hoy={panel.hoy}
        />
      ) : (
        <ListaPorPagar
          key={`${vista}-${quien}`}
          filas={vista === "primeros" ? panel.primeros : panel.recibida}
          verMontos={panel.verMontos}
          puedeMarcar={panel.puedeMarcar}
          conComprobante={!completo.sinComprobantes}
          hoy={panel.hoy}
          recibida={vista === "recibida"}
        />
      )}
    </div>
  );
}

function Producto({ f }: { f: FilaPago }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      {f.foto ? (
        <FotoAmpliable src={f.foto} alt={f.productos[0] ?? f.orden} className="h-10 w-10 shrink-0 rounded-md border border-border object-cover" />
      ) : (
        <span aria-hidden="true" className="h-10 w-10 shrink-0 rounded-md border border-border bg-muted" />
      )}
      <div className="min-w-0">
        <p className="m-0 truncate text-sm font-medium">
          {f.productos[0] ?? "Sin producto"}
          {f.productos.length > 1 && <span className="font-normal text-muted-foreground"> y {f.productos.length - 1} más</span>}
        </p>
        <p className="m-0 text-xs text-muted-foreground tabular-nums">
          {f.orden}
          {f.codigo ? ` · ${f.codigo}` : ""}
          {f.pais ? ` · ${f.pais}` : ""}
          {f.unidades != null ? ` · ${f.unidades.toLocaleString("es-PA")} u.` : ""}
          {f.quien ? ` · ${cortoQuienPaga(f.quien)}` : ""}
        </p>
      </div>
    </div>
  );
}

function ListaPorPagar({
  filas,
  verMontos,
  puedeMarcar,
  conComprobante,
  hoy,
  recibida,
}: {
  filas: FilaPago[];
  verMontos: boolean;
  puedeMarcar: boolean;
  conComprobante: boolean;
  hoy: string;
  recibida: boolean;
}) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [diaPago, setDiaPago] = useState(hoy);
  const [registrando, setRegistrando] = useState(false);
  const [referencia, setReferencia] = useState("");
  const [archivo, setArchivo] = useState<File | null>(null);
  const [pendiente, start] = useTransition();
  const elegibles = filas.filter((f) => f.monto !== null && !f.soloVer);
  const elegidas = filas.filter((f) => marcadas.has(clavePago(f.compraId, f.pago)));
  const t = totalDePagos(elegidas);
  const todas = elegibles.length > 0 && elegidas.length === elegibles.length;

  if (filas.length === 0) return <p className="m-0 rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground">{recibida ? "No hay mercancía recibida por pagar." : "No hay primeros pagos por hacer."}</p>;

  const elegirArchivo = (f: File) => {
    const motivo = motivoComprobante(f);
    if (motivo) mostrarToast(motivo, "destructive");
    else setArchivo(f);
  };

  const alternar = (f: FilaPago) =>
    setMarcadas((antes) => {
      const nuevo = new Set(antes);
      const k = clavePago(f.compraId, f.pago);
      if (nuevo.has(k)) nuevo.delete(k);
      else nuevo.add(k);
      return nuevo;
    });

  function guardarPago() {
    start(async () => {
      let subido: { ruta: string; nombre: string } | null = null;
      if (archivo) {
        const r = await subirComprobante(archivo);
        if ("error" in r) {
          mostrarToast(r.error, "destructive");
          return;
        }
        subido = r;
      }
      const r = await marcarPagadosFinanzas(
        elegidas.map((f) => ({ compraId: f.compraId, pago: f.pago, monto: f.monto })),
        diaPago,
        { referencia, ruta: subido?.ruta ?? null, nombre: subido?.nombre ?? null },
      );
      if (r.error) {
        mostrarToast(r.error, "destructive");
        return;
      }
      mostrarToast(r.marcados === 1 ? "Pago guardado: 1 orden." : `Pago guardado: ${r.marcados} órdenes${subido ? " con su comprobante" : ""}.`);
      setMarcadas(new Set());
      setRegistrando(false);
      setReferencia("");
      setArchivo(null);
      router.refresh();
    });
  }

  const total = totalDePagos(filas);
  return (
    <div className="flex flex-col gap-3">
      {puedeMarcar && elegibles.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primario/30 bg-primario-suave px-3 py-2 text-sm">
          <label className="flex min-h-9 cursor-pointer items-center gap-2 font-medium">
            <input type="checkbox" checked={todas} onChange={() => setMarcadas(todas ? new Set() : new Set(elegibles.map((f) => clavePago(f.compraId, f.pago))))} className="h-4 w-4 accent-[var(--primario)]" />
            {todas ? "Quitar la selección" : "Elegir todos"}
          </label>
          <span className="ml-auto flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={pendiente || elegidas.length === 0}
              aria-expanded={registrando}
              onClick={() => setRegistrando(true)}
              className={`inline-flex min-h-9 items-center rounded-md bg-primario px-3.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50 ${anilloFoco}`}
            >
              {`Marcar pagado${elegidas.length ? ` (${elegidas.length}${verMontos ? ` · ${dinero(t.total)}` : ""})` : ""}`}
            </button>
          </span>
        </div>
      )}
      {puedeMarcar && registrando && elegidas.length > 0 && (
        <section aria-label="Registrar el pago" className="flex flex-col gap-3 rounded-lg border border-primario/40 bg-card p-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="m-0 text-sm font-semibold">
              Un pago para {elegidas.length === 1 ? "1 orden" : `${elegidas.length} órdenes`}
              {verMontos && <span className="tabular-nums"> · {dinero(t.total)}</span>}
            </h3>
            <span className="text-xs text-muted-foreground">Todas quedan pagadas con el mismo comprobante.</span>
          </div>
          <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
            {elegidas.map((f) => (
              <li key={clavePago(f.compraId, f.pago)} className="rounded-full bg-primario-suave px-2.5 py-1 text-xs tabular-nums text-primario">
                {/* El código de compra (ECOM01-0418), que es como Finanzas las conoce; sin él, la OC. */}
                {f.codigo ?? f.orden}
                {verMontos && f.monto !== null ? ` · ${dinero(f.monto)}` : ""}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-end gap-3 text-sm">
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">Pagado el</span>
              <input type="date" value={diaPago} max={hoy} onChange={(e) => setDiaPago(e.target.value)} className={fieldClassSm} />
            </label>
            <label className="flex min-w-[14rem] flex-1 flex-col gap-1">
              <span className="text-xs text-muted-foreground">Referencia (opcional)</span>
              <input type="text" value={referencia} maxLength={200} onChange={(e) => setReferencia(e.target.value)} placeholder="N.º de transferencia, banco…" className={fieldClassSm} />
            </label>
            {conComprobante && (
              <div className="flex flex-col gap-1">
                <span className="text-xs text-muted-foreground">Comprobante</span>
                {archivo ? (
                  <span className="inline-flex min-h-9 max-w-[18rem] items-center gap-1.5 rounded-md border border-primario/40 bg-primario-suave px-2.5 text-xs text-primario">
                    <AdjuntoIcon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{archivo.name}</span>
                    <button type="button" onClick={() => setArchivo(null)} disabled={pendiente} className={`rounded p-0.5 hover:bg-primario/10 ${anilloFoco}`}>
                      <CerrarIcon className="h-3.5 w-3.5" />
                      <span className="sr-only">Quitar el comprobante</span>
                    </button>
                  </span>
                ) : (
                  <ElegirComprobante alElegir={elegirArchivo} texto="Adjuntar comprobante" deshabilitado={pendiente} />
                )}
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {conComprobante && !archivo && <span className="mr-auto text-xs text-muted-foreground">Sin comprobante se puede subir después, en «Pagados».</span>}
            <button type="button" disabled={pendiente} onClick={() => setRegistrando(false)} className={claseSecundario}>
              Cancelar
            </button>
            <button type="button" disabled={pendiente || !diaPago} onClick={guardarPago} className={`inline-flex min-h-9 items-center rounded-md bg-primario px-3.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50 ${anilloFoco}`}>
              {pendiente ? "Guardando…" : "Guardar pago"}
            </button>
          </div>
        </section>
      )}
      <ul className="m-0 flex list-none flex-col divide-y divide-border rounded-lg border border-border bg-card p-0">
        {filas.map((f) => {
          const k = clavePago(f.compraId, f.pago);
          return (
            <li key={k} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-3 py-2 sm:grid-cols-[auto_minmax(0,1fr)_9rem_7rem_7rem]">
              {puedeMarcar && !f.soloVer ? (
                <label className="flex min-h-10 min-w-8 cursor-pointer items-center justify-center">
                  <input type="checkbox" checked={marcadas.has(k)} disabled={f.monto === null} onChange={() => alternar(f)} className="h-4 w-4 accent-[var(--primario)]" />
                  <span className="sr-only">Elegir {f.orden}</span>
                </label>
              ) : (
                <span className="min-w-8">{f.soloVer && <span className="sr-only">No lo paga Finanzas: no se marca aquí</span>}</span>
              )}
              <Producto f={f} />
              <span className="hidden text-xs text-muted-foreground sm:block">{f.etapa}</span>
              <span className="hidden text-xs text-muted-foreground tabular-nums sm:block">
                {recibida ? "Llegó" : "1.er pago"} {dia(f.fecha)}
              </span>
              <span className="text-right text-sm font-semibold tabular-nums">{f.monto === null ? <span className="text-xs font-normal text-destructive">{verMontos ? "Sin monto" : "—"}</span> : dinero(f.monto)}</span>
            </li>
          );
        })}
      </ul>
      {verMontos && (
        <p className="m-0 text-right text-sm">
          Total: <span className="font-semibold tabular-nums">{dinero(total.total)}</span>
          {total.sinMonto > 0 && <span className="text-muted-foreground"> · {total.sinMonto === 1 ? "1 sin monto (anótalo en la compra)" : `${total.sinMonto} sin monto (anótalos en la compra)`}</span>}
        </p>
      )}
    </div>
  );
}

/** Lo pagado, agrupado por pago: cada pago con su día, quién lo marcó, la referencia, el comprobante y las órdenes que cubrió. */
/** «Descargar PDF» de un pago por lote (14 dic 2026, pedido de Hernán): la hoja imprimible con las órdenes de ese pago, el total, la referencia y las firmas. Se arma en el navegador. */
function BotonPdfPago({ pago, filas }: { pago: PagoComprobante | null; filas: FilaPagado[] }) {
  const { mostrarToast } = useToast();
  const [armando, setArmando] = useState(false);

  async function descargar() {
    setArmando(true);
    try {
      const { pagoLoteAPdf, nombreArchivoPagoLote } = await import("@/lib/compras/pago-lote-pdf");
      const diaPago = pago?.dia ?? filas[0].dia;
      const bytes = await pagoLoteAPdf({
        dia: diaPago,
        referencia: pago?.referencia ?? null,
        registradoPor: pago?.creadoPor ?? filas[0].pagadoPor,
        comprobante: pago?.nombreArchivo ?? null,
        filas: filas.map((f) => ({ orden: f.orden, codigo: f.codigo, productos: f.productos, pais: f.pais, unidades: f.unidades, pago: f.pago, quien: f.quien, monto: f.monto })),
      });
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
      const enlace = document.createElement("a");
      enlace.href = url;
      enlace.download = nombreArchivoPagoLote(diaPago, pago?.referencia ?? null);
      document.body.appendChild(enlace);
      enlace.click();
      enlace.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      mostrarToast("PDF descargado");
    } catch {
      mostrarToast("No se pudo armar el PDF. Inténtalo de nuevo.", "destructive");
    } finally {
      setArmando(false);
    }
  }

  return (
    <button type="button" onClick={descargar} disabled={armando} className={claseSecundario} aria-label={`Descargar el PDF del pago${pago?.referencia ? ` ${pago.referencia}` : ""}`}>
      <DescargarIcon className="h-3.5 w-3.5" />
      {armando ? "Armando…" : "Descargar PDF"}
    </button>
  );
}

function ListaPagados({
  filas,
  comprobantes,
  verMontos,
  puedeMarcar,
  puedeFacturar,
  hoy,
}: {
  filas: FilaPagado[];
  comprobantes: Record<string, PagoComprobante>;
  verMontos: boolean;
  puedeMarcar: boolean;
  /** Puede subir la factura de cada compra (migración 1016). */
  puedeFacturar: boolean;
  hoy: string;
}) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [pendiente, start] = useTransition();
  // El pago que se está corrigiendo (día y referencia).
  const [editando, setEditando] = useState<{ id: string; dia: string; referencia: string } | null>(null);
  if (filas.length === 0) return <p className="m-0 rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground">Todavía no hay pagos marcados.</p>;

  // Un grupo por pago; lo marcado antes de los comprobantes va cada uno solo.
  const grupos: { clave: string; pago: PagoComprobante | null; comprobanteId: string | null; filas: FilaPagado[] }[] = [];
  const indice = new Map<string, number>();
  for (const f of filas) {
    const clave = f.comprobanteId ?? `solo-${f.id}`;
    const i = indice.get(clave);
    if (i === undefined) {
      indice.set(clave, grupos.length);
      grupos.push({ clave, pago: f.comprobanteId ? (comprobantes[f.comprobanteId] ?? null) : null, comprobanteId: f.comprobanteId, filas: [f] });
    } else grupos[i].filas.push(f);
  }

  function deshacer(id: string) {
    start(async () => {
      const r = await deshacerPagoFinanzas(id);
      if (r.error) mostrarToast(r.error, "destructive");
      else {
        mostrarToast("Listo: la orden volvió a su lista.");
        router.refresh();
      }
    });
  }

  function guardarEdicion() {
    if (!editando) return;
    const e = editando;
    start(async () => {
      const r = await editarPagoFinanzas(e.id, e.dia, e.referencia);
      if (r.error) mostrarToast(r.error, "destructive");
      else {
        mostrarToast("Pago corregido.");
        setEditando(null);
        router.refresh();
      }
    });
  }

  function adjuntar(comprobanteId: string, f: File) {
    const motivo = motivoComprobante(f);
    if (motivo) {
      mostrarToast(motivo, "destructive");
      return;
    }
    start(async () => {
      const subido = await subirComprobante(f);
      if ("error" in subido) {
        mostrarToast(subido.error, "destructive");
        return;
      }
      const r = await adjuntarComprobantePago(comprobanteId, subido.ruta, subido.nombre);
      if (r.error) mostrarToast(r.error, "destructive");
      else {
        mostrarToast("Comprobante guardado.");
        router.refresh();
      }
    });
  }

  function adjuntarFactura(compraId: string, f: File) {
    const motivo = motivoComprobante(f);
    if (motivo) {
      mostrarToast(motivo.replace("El comprobante", "La factura"), "destructive");
      return;
    }
    start(async () => {
      const nombre = f.name || (f.type === "application/pdf" ? "factura.pdf" : "factura.png");
      const permiso = await prepararSubidaFactura(compraId, nombre);
      if ("error" in permiso) {
        mostrarToast(permiso.error, "destructive");
        return;
      }
      const { error } = await supabase.storage.from("wms-compras").uploadToSignedUrl(permiso.ruta, permiso.token, f, { contentType: f.type || "application/octet-stream" });
      if (error) {
        mostrarToast("No se pudo subir la factura.", "destructive");
        return;
      }
      const r = await adjuntarFacturaCompra(compraId, permiso.ruta, nombre);
      if (r.error) mostrarToast(r.error, "destructive");
      else {
        mostrarToast(r.enlazadas ? "Factura guardada y enlazada a su línea del libro." : "Factura guardada. Se enlaza al libro cuando el pago se concilie con el banco.");
        router.refresh();
      }
    });
  }

  return (
    <div className="flex flex-col gap-3">
      {grupos.map((g) => {
        const primera = g.filas[0];
        const t = totalDePagos(g.filas);
        return (
          <section key={g.clave} aria-label={`Pago del ${dia(primera.dia)}`} className="overflow-hidden rounded-lg border border-border bg-card">
            <header className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-border bg-primario-suave px-3 py-2">
              <div className="min-w-0 text-sm">
                <span className="font-semibold">Pago del {dia(g.pago?.dia ?? primera.dia)}</span>
                <span className="text-muted-foreground">
                  {" · "}
                  {g.filas.length === 1 ? "1 orden" : `${g.filas.length} órdenes`}
                  {(g.pago?.creadoPor ?? primera.pagadoPor) ? ` · ${g.pago?.creadoPor ?? primera.pagadoPor}` : ""}
                  {g.pago?.referencia ? ` · Ref. ${g.pago.referencia}` : ""}
                </span>
              </div>
              <span className="ml-auto flex flex-wrap items-center gap-2">
                {verMontos && <span className="text-sm font-semibold tabular-nums">{dinero(t.total)}</span>}
                {g.pago?.url && (
                  <a href={g.pago.url} target="_blank" rel="noopener noreferrer" className={claseSecundario} title={g.pago.nombreArchivo ?? undefined}>
                    <AdjuntoIcon className="h-3.5 w-3.5" />
                    Ver comprobante
                  </a>
                )}
                {verMontos && <BotonPdfPago pago={g.pago} filas={g.filas} />}
                {g.comprobanteId && puedeMarcar && editando?.id !== g.comprobanteId && (
                  <button
                    type="button"
                    disabled={pendiente}
                    onClick={() => setEditando({ id: g.comprobanteId!, dia: g.pago?.dia ?? primera.dia, referencia: g.pago?.referencia ?? "" })}
                    className={claseSecundario}
                  >
                    Editar
                  </button>
                )}
                {g.comprobanteId && puedeMarcar && (
                  <ElegirComprobante alElegir={(f) => adjuntar(g.comprobanteId!, f)} texto={g.pago?.nombreArchivo ? "Cambiar" : "Adjuntar comprobante"} deshabilitado={pendiente} />
                )}
                {g.comprobanteId && !g.pago?.nombreArchivo && !puedeMarcar && <span className="text-xs text-muted-foreground">Sin comprobante</span>}
              </span>
            </header>
            {editando && editando.id === g.comprobanteId && (
              <div className="flex flex-wrap items-end gap-3 border-b border-border px-3 py-2.5 text-sm">
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-muted-foreground">Pagado el</span>
                  <input type="date" value={editando.dia} max={hoy} onChange={(e) => setEditando({ ...editando, dia: e.target.value })} className={fieldClassSm} />
                </label>
                <label className="flex min-w-[14rem] flex-1 flex-col gap-1">
                  <span className="text-xs text-muted-foreground">Referencia</span>
                  <input
                    type="text"
                    value={editando.referencia}
                    maxLength={200}
                    onChange={(e) => setEditando({ ...editando, referencia: e.target.value })}
                    placeholder="N.º de transferencia, banco…"
                    className={fieldClassSm}
                  />
                </label>
                <span className="ml-auto flex gap-2">
                  <button type="button" disabled={pendiente} onClick={() => setEditando(null)} className={claseSecundario}>
                    Cancelar
                  </button>
                  <button type="button" disabled={pendiente || !editando.dia} onClick={guardarEdicion} className={`inline-flex min-h-9 items-center rounded-md bg-primario px-3.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50 ${anilloFoco}`}>
                    {pendiente ? "Guardando…" : "Guardar cambios"}
                  </button>
                </span>
              </div>
            )}
            <ul className="m-0 flex list-none flex-col divide-y divide-border p-0">
              {g.filas.map((f) => (
                <li key={f.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-3 py-2 sm:grid-cols-[minmax(0,1fr)_8rem_auto_7rem_auto]">
                  <Producto f={f} />
                  <span className="hidden text-xs text-muted-foreground sm:block">{f.pago === 1 ? "Primer pago" : "Mercancía recibida"}</span>
                  <span className="col-span-2 flex flex-wrap items-center gap-2 sm:col-span-1">
                    {f.facturaUrl && (
                      <a href={f.facturaUrl} target="_blank" rel="noopener noreferrer" className={claseSecundario} title={f.facturaNombre ?? undefined}>
                        <AdjuntoIcon className="h-3.5 w-3.5" />
                        Ver factura
                      </a>
                    )}
                    {puedeFacturar ? (
                      <ElegirComprobante alElegir={(a) => adjuntarFactura(f.compraId, a)} texto={f.facturaNombre ? "Cambiar factura" : "Subir factura"} deshabilitado={pendiente} etiqueta={`Elegir la factura de ${f.orden}`} />
                    ) : (
                      !f.facturaNombre && <span className="text-xs text-muted-foreground">Sin factura</span>
                    )}
                  </span>
                  <span className="text-right text-sm font-semibold tabular-nums">{verMontos ? dinero(f.monto) : "—"}</span>
                  {f.puedeDeshacer ? (
                    <button type="button" disabled={pendiente} onClick={() => deshacer(f.id)} className={`min-h-9 rounded-md px-2 text-xs font-medium text-primario underline-offset-2 hover:underline disabled:opacity-50 ${anilloFoco}`}>
                      Deshacer
                    </button>
                  ) : (
                    <span className="hidden sm:block" />
                  )}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
