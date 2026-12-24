"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { CamposMerma } from "@/components/inventario/campos-merma";
import { SubirPruebas, type PruebaSubida } from "@/components/inventario/subir-pruebas";
import { Badge } from "@/components/ui/badge";
import { Campo } from "@/components/ui/campo-ficha";
import { FechaHora } from "@/components/ui/fecha-hora";
import { FichaCrear } from "@/components/ui/ficha-crear";
import { anilloFoco, fieldClass } from "@/components/ui/field";
import { Seccion } from "@/components/ui/seccion-ficha";
import { Ventana } from "@/components/ui/ventana";
import { CampoSkuMaestro, ProveedorSkusMaestros, type OpcionSkuMaestro } from "@/components/ui/selector-sku-maestro";
import { useToast } from "@/components/ui/toast";
import { ContenedorTabla } from "@/components/tabla/contenedor-tabla";
import { claseCeldaColumna, claseEncabezadoColumna, claseFilaEncabezado } from "@/components/tabla/estilos-tabla";
import { formatearFecha } from "@/lib/formato";
import { AlertaIcon, InventarioIcon, ProductoIcon } from "@/lib/nav-icons";
import { MOTIVO_CORTO, leerMerma, tiendasDeDiferencia, esBajaTotal, esOrigenDePerdida, esSinRetiro, etiquetaLargaOrigen, etiquetaOrigen, numeroDiferencia, origenesDe, saleDelFisico, soloEnPanama, type Motivo } from "@/lib/wms/diferencias";
import { anularDiferencia, pasarBajaAFinanzas, prepararPruebasDiferencia, registrarDefectuoso } from "./registro-actions";
import { useListasEspacio } from "@/components/espacio-contexto";

/** Un registro como lo ve bodega: sin costos ni lo que decide Finanzas. */
export interface RegistroVista {
  id: string;
  numero: number;
  fecha: string;
  creadoEn: string;
  origen: string;
  motivo: string;
  tienda: string;
  producto: string;
  unidades: number;
  descripcion: string | null;
  compra: string | null;
  pedido: string | null;
  guia: string | null;
  por: string | null;
  pruebas: { url: string; video: boolean }[];
  anulado: boolean;
  /** Una baja de stock que falta pasar a Finanzas (Panamá). */
  porPasar: boolean;
  /** Lo puede anular quien lo mira (lo registró o está a cargo del inventario) y Finanzas todavía no lo trabajó. */
  anulable: boolean;
}

/**
 * Inventario › Defectuosos: el registro de lo que se daña (regla del 16 dic 2026). Despacho anota aquí lo que se daña al
 * empacar, las devoluciones que vuelven dañadas y las muestras abiertas; en Panamá también faltantes, vencidos y lo sacado para fotos (22 dic 2026). Lo de una llegada lo anota Recepción y aparece
 * aquí solo. Si es de Clicksi, las pruebas son obligatorias. No se muestra ningún costo.
 */
export function RegistrosDefectuosos({ registros, opciones, bodegas, puedeEscribir, sinTabla, pais, puedePasar }: { registros: RegistroVista[]; opciones: OpcionSkuMaestro[]; bodegas: { id: string; nombre: string }[]; puedeEscribir: boolean; sinTabla: boolean; pais: string; puedePasar: boolean }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [pendiente, start] = useTransition();
  const [verAnulados, setVerAnulados] = useState(false);
  const visibles = registros.filter((r) => verAnulados || !r.anulado);
  // «Pasar a Finanzas» para las bajas de stock: se marcan las líneas y se elige el origen y la tienda que la asume.
  const porPasar = puedePasar ? registros.filter((r) => r.porPasar) : [];
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [pasando, setPasando] = useState(false);
  const [merma, setMerma] = useState({ origen: "", tienda: "" });
  const [errorPase, setErrorPase] = useState<string | null>(null);
  const marcadasVigentes = porPasar.filter((r) => marcadas.has(r.id));
  const alternar = (id: string, marcada: boolean) =>
    setMarcadas((antes) => {
      const siguiente = new Set(antes);
      if (marcada) siguiente.add(id);
      else siguiente.delete(id);
      return siguiente;
    });
  const pasar = () => {
    const m = leerMerma({ ...merma, nota: "Baja de stock" });
    if ("error" in m) return setErrorPase(m.error);
    start(async () => {
      const x = await pasarBajaAFinanzas({ ids: marcadasVigentes.map((r) => r.id), ...merma }).catch(() => ({ error: "No se pudo pasar a Finanzas." }) as { error?: string; mensaje?: string });
      if (x.error) return setErrorPase(x.error);
      mostrarToast(x.mensaje ?? "Pasada a Finanzas", "success");
      setPasando(false);
      setMarcadas(new Set());
      router.refresh();
    });
  };
  const anular = (r: RegistroVista) => {
    if (!confirm(`¿Anular ${numeroDiferencia(r.numero)}? No devuelve unidades al inventario.`)) return;
    start(async () => {
      const x = await anularDiferencia(r.id);
      if (x.error) return mostrarToast(x.error, "destructive");
      mostrarToast(`${numeroDiferencia(r.numero)} anulado`);
      router.refresh();
    });
  };
  return (
    <section aria-labelledby="titulo-registros" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="titulo-registros" className="m-0 text-base font-semibold">
          Registro de dañados y diferencias
        </h2>
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <input type="checkbox" checked={verAnulados} onChange={(e) => setVerAnulados(e.target.checked)} />
          Ver anulados
        </label>
        <div className="ml-auto">{puedeEscribir && !sinTabla && <RegistrarDefectuoso opciones={opciones} bodegas={bodegas} pais={pais} />}</div>
      </div>
      {porPasar.length > 0 && !sinTabla && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card px-4 py-2.5 text-sm">
          <span>
            <b className="tabular-nums">{porPasar.length.toLocaleString("es-PA")}</b> {porPasar.length === 1 ? "línea de baja de stock espera" : "líneas de baja de stock esperan"} pasar a Finanzas
          </span>
          <button type="button" onClick={() => setMarcadas(marcadasVigentes.length === porPasar.length ? new Set() : new Set(porPasar.map((r) => r.id)))} className={`min-h-9 cursor-pointer rounded-md border border-border-control bg-card px-3 text-xs font-medium hover:bg-muted ${anilloFoco}`}>
            {marcadasVigentes.length === porPasar.length ? "Quitar la marca a todas" : "Marcar todas"}
          </button>
          <button
            type="button"
            disabled={marcadasVigentes.length === 0}
            onClick={() => {
              setMerma({ origen: "", tienda: "" });
              setErrorPase(null);
              setPasando(true);
            }}
            className={`ml-auto min-h-9 cursor-pointer rounded-md bg-primario px-4 text-sm font-semibold text-white disabled:cursor-default disabled:opacity-50 ${anilloFoco}`}
          >
            Pasar a Finanzas{marcadasVigentes.length > 0 ? ` (${marcadasVigentes.length.toLocaleString("es-PA")})` : ""}
          </button>
        </div>
      )}
      {sinTabla ? (
        <p role="alert" className="m-0 rounded-lg border border-border bg-card px-4 py-3 text-sm">
          Falta correr la migración 1035 en Supabase para registrar dañados y diferencias.
        </p>
      ) : (
        <ContenedorTabla ariaLabel="Registro de dañados y diferencias">
          <table className="tabla-datos w-full min-w-[56rem] border-collapse text-sm">
            <thead>
              <tr className={claseFilaEncabezado}>
                {porPasar.length > 0 && (
                  <th scope="col" className={`${claseEncabezadoColumna} w-8`}>
                    <span className="sr-only">Marcar para pasar a Finanzas</span>
                  </th>
                )}
                <th scope="col" className={claseEncabezadoColumna}>N.º</th>
                <th scope="col" className={claseEncabezadoColumna}>Fecha</th>
                <th scope="col" className={claseEncabezadoColumna}>Origen</th>
                <th scope="col" className={claseEncabezadoColumna}>Tienda</th>
                <th scope="col" className={claseEncabezadoColumna}>Producto</th>
                <th scope="col" className={`${claseEncabezadoColumna} text-right`}>Unidades</th>
                <th scope="col" className={claseEncabezadoColumna}>Qué pasó</th>
                <th scope="col" className={claseEncabezadoColumna}>Pruebas</th>
                <th scope="col" className={claseEncabezadoColumna}>Registró</th>
              </tr>
            </thead>
            <tbody>
              {visibles.length === 0 && (
                <tr>
                  <td colSpan={porPasar.length > 0 ? 10 : 9} className="px-4 py-8 text-center text-sm text-muted-foreground">
                    Todavía no hay registros.
                  </td>
                </tr>
              )}
              {visibles.map((r) => (
                <tr key={r.id} className={`border-b border-border align-top ${r.anulado ? "text-muted-foreground line-through" : ""}`}>
                  {porPasar.length > 0 && (
                    <td className={claseCeldaColumna}>
                      {r.porPasar && <input type="checkbox" checked={marcadas.has(r.id)} onChange={(e) => alternar(r.id, e.target.checked)} aria-label={`Marcar ${numeroDiferencia(r.numero)} para pasar a Finanzas`} />}
                    </td>
                  )}
                  <td className={`${claseCeldaColumna} whitespace-nowrap font-medium`}>{numeroDiferencia(r.numero)}</td>
                  <td className={`${claseCeldaColumna} whitespace-nowrap`}>{formatearFecha(r.fecha)}</td>
                  <td className={claseCeldaColumna}>
                    {etiquetaOrigen(r.origen)}
                    {r.compra && <span className="block text-xs text-muted-foreground">{r.compra}</span>}
                  </td>
                  <td className={claseCeldaColumna}>
                    {esBajaTotal(r.origen) ? "—" : r.tienda}
                    {r.pedido && <span className="block text-xs text-muted-foreground">Pedido {r.pedido}{r.guia ? ` · guía ${r.guia}` : ""}</span>}
                  </td>
                  <td className={claseCeldaColumna}>{r.producto}</td>
                  <td className={`${claseCeldaColumna} text-right tabular-nums font-semibold`}>{r.unidades.toLocaleString("es-PA")}</td>
                  <td className={claseCeldaColumna}>
                    {r.porPasar && <Badge tone="warning">Falta pasar a Finanzas</Badge>}
                    {!soloEnPanama(r.origen) && !esBajaTotal(r.origen) && <Badge tone={r.motivo === "danado" ? "warning" : "neutral"}>{MOTIVO_CORTO[r.motivo as Motivo] ?? r.motivo}</Badge>}
                    {r.descripcion && <span className="mt-0.5 block text-xs">{r.descripcion}</span>}
                  </td>
                  <td className={claseCeldaColumna}>
                    {r.pruebas.length === 0 ? (
                      <span className="text-muted-foreground">Sin pruebas</span>
                    ) : (
                      <span className="flex flex-wrap gap-1">
                        {r.pruebas.map((p, i) => (
                          <a key={p.url} href={p.url} target="_blank" rel="noopener noreferrer" className={`rounded border border-border-control px-1.5 py-0.5 text-xs hover:bg-muted ${anilloFoco}`}>
                            {p.video ? "Video" : "Foto"} {i + 1}
                            <span className="sr-only"> de {numeroDiferencia(r.numero)} (se abre en otra pestaña)</span>
                          </a>
                        ))}
                      </span>
                    )}
                  </td>
                  <td className={claseCeldaColumna}>
                    <span className="block">{r.por ?? "—"}</span>
                    <span className="block text-xs text-muted-foreground">
                      <FechaHora iso={r.creadoEn} />
                    </span>
                    {r.anulable && !r.anulado && (
                      <button type="button" disabled={pendiente} onClick={() => anular(r)} aria-label={`Anular ${numeroDiferencia(r.numero)}`} className={`mt-1 rounded border border-border-control px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted ${anilloFoco}`}>
                        Anular
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ContenedorTabla>
      )}
      <Ventana abierto={pasando} alCerrar={() => !pendiente && setPasando(false)} titulo="Pasar a Finanzas" ancho="sm">
        {pasando && (
          <form
            noValidate
            className="flex flex-col gap-3 p-5 text-sm"
            onSubmit={(e) => {
              e.preventDefault();
              pasar();
            }}
          >
            <ul className="m-0 flex max-h-40 list-none flex-col gap-0.5 overflow-y-auto rounded-lg border border-border p-2 text-xs">
              {marcadasVigentes.map((r) => (
                <li key={r.id} className="flex justify-between gap-3">
                  <span className="min-w-0 truncate">{r.producto}</span>
                  <span className="shrink-0 tabular-nums">{r.unidades.toLocaleString("es-PA")} u.</span>
                </li>
              ))}
            </ul>
            <p className="m-0 text-xs text-muted-foreground">Llegan a Mermas por aprobar con este origen y esta tienda, y cada una conserva su motivo. El inventario no cambia: las unidades ya salieron.</p>
            <CamposMerma
              {...merma}
              alCambiar={(m) => {
                setMerma(m);
                setErrorPase(null);
              }}
            />
            {errorPase && (
              <p role="alert" className="m-0 text-xs font-semibold text-destructive">
                {errorPase}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPasando(false)} disabled={pendiente} className={`min-h-9 cursor-pointer rounded-md border border-border-control bg-card px-4 text-sm font-medium hover:bg-muted ${anilloFoco}`}>
                Cancelar
              </button>
              <button type="submit" disabled={pendiente} className={`min-h-9 cursor-pointer rounded-md bg-primario px-4 text-sm font-semibold text-white disabled:cursor-default disabled:opacity-50 ${anilloFoco}`}>
                {pendiente ? "Pasando…" : `Pasar ${marcadasVigentes.length.toLocaleString("es-PA")} ${marcadasVigentes.length === 1 ? "línea" : "líneas"}`}
              </button>
            </div>
          </form>
        )}
      </Ventana>
    </section>
  );
}

function RegistrarDefectuoso({ opciones, bodegas, pais }: { opciones: OpcionSkuMaestro[]; bodegas: { id: string; nombre: string }[]; pais: string }) {
  const router = useRouter();
  const [sku, setSku] = useState<OpcionSkuMaestro | null>(null);
  const { principal } = useListasEspacio();
  const [origen, setOrigen] = useState("despacho");
  const [tienda, setTienda] = useState("");
  const [pruebas, setPruebas] = useState<PruebaSubida[]>([]);
  const [marcar, setMarcar] = useState(true);
  const clicksi = tienda === "Clicksi";
  // Faltante, vencido, uso interno u otro: se elige quién la asume (Clicksi no: a ellos se les cobra).
  const perdida = esOrigenDePerdida(origen);
  const fuera = saleDelFisico(origen);
  // Reembolso sin retiro: el cliente se queda el producto; no mueve el inventario y solo pide el pedido.
  const sinRetiro = esSinRetiro(origen);
  const reiniciar = () => {
    setSku(null);
    setOrigen("despacho");
    setTienda("");
    setPruebas([]);
    setMarcar(true);
  };
  return (
    <FichaCrear
      titulo="Registrar dañado o faltante"
      etiquetaBoton="Registrar"
      etiquetaCrear="Guardar registro"
      action={registrarDefectuoso}
      mensajeExito="Registro guardado"
      ocultos={{ sku_maestro_id: sku?.id ?? "", pruebas: JSON.stringify(pruebas.map((p) => p.ruta)) }}
      puedeExtra={!!sku && (!clicksi || sinRetiro || pruebas.length > 0)}
      alAbrir={reiniciar}
      alGuardar={() => router.refresh()}
    >
      {({ faltante }) => (
        <>
          <Seccion titulo="Producto" icono={ProductoIcon}>
            <div className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-muted-foreground">
                Producto <span className="text-destructive">*</span>
              </span>
              <ProveedorSkusMaestros opciones={opciones}>
                <CampoSkuMaestro valor={sku?.id ?? null} alCambiar={setSku} etiquetaAria="Producto" placeholder="Busca por nombre, SKU o N.º" />
              </ProveedorSkusMaestros>
            </div>
            <Campo etiqueta="Unidades" id="def-unidades" obligatorio faltante={faltante}>
              <input id="def-unidades" name="unidades" type="number" min="1" step="1" inputMode="numeric" required aria-invalid={faltante === "def-unidades" || undefined} placeholder="Ej: 2" className={fieldClass} />
            </Campo>
          </Seccion>
          <Seccion titulo="Qué pasó" icono={AlertaIcon}>
            <div className="grid grid-cols-2 gap-3">
              <Campo etiqueta="Origen" id="def-origen" obligatorio faltante={faltante}>
                <select id="def-origen" name="origen" required value={origen} onChange={(e) => {
                    setOrigen(e.target.value);
                    if (esOrigenDePerdida(e.target.value) && clicksi) setTienda("");
                  }} className={fieldClass}>
                  {origenesDe(pais).map((o) => (
                    <option key={o.id} value={o.id}>
                      {etiquetaLargaOrigen(o.id)}
                    </option>
                  ))}
                </select>
              </Campo>
              <Campo etiqueta={perdida ? "Tienda que la asume" : sinRetiro ? "Tienda del pedido" : "Tienda"} id="def-tienda" obligatorio faltante={faltante}>
                <select id="def-tienda" name="tienda" required value={tienda} onChange={(e) => setTienda(e.target.value)} aria-invalid={faltante === "def-tienda" || undefined} className={fieldClass}>
                  <option value="">Elige la tienda</option>
                  {tiendasDeDiferencia(principal, perdida).map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </Campo>
            </div>
            {sinRetiro && <p className="m-0 text-xs text-muted-foreground">El pedido ya se reembolsó y el cliente se queda con el producto. No baja el stock (esa unidad ya salió con el pedido); llega a Finanzas › Mermas por aprobar con su costo, a cargo de la tienda del pedido.</p>}
            {origen === "recepcion" && <p className="m-0 text-xs text-warning">Usa Recepción solo para un daño que se notó después de recibir, al abrir las cajas. Lo de la llegada se anota al recibir la compra.</p>}
            <Campo etiqueta={perdida ? "Nota: qué pasó" : "Descripción"} id="def-descripcion" obligatorio faltante={faltante}>
              <textarea id="def-descripcion" name="descripcion" required rows={2} maxLength={600} aria-invalid={faltante === "def-descripcion" || undefined} placeholder={origen === "perdida" ? "Ej: Depósito Externo confirmó 240 y entregó 238" : sinRetiro ? "Ej: llegó dañado, se reembolsó y no se retira" : "Ej: frasco roto"} className={fieldClass} />
            </Campo>
            <div className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-muted-foreground">Pruebas{clicksi && !sinRetiro ? " (obligatorias para Clicksi)" : sinRetiro ? " (opcionales)" : ""}</span>
              <SubirPruebas pruebas={pruebas} alCambiar={setPruebas} preparar={prepararPruebasDiferencia} etiqueta="Fotos o videos del producto dañado" conVideo obligatoria={clicksi && !sinRetiro} />
            </div>
          </Seccion>
          {(clicksi || origen === "devolucion" || sinRetiro) && (
            <Seccion titulo={clicksi && !sinRetiro ? "Datos para cobrarle a Clicksi" : "Datos del pedido"} icono={AlertaIcon}>
              <div className="grid grid-cols-2 gap-3">
                <Campo etiqueta="Número de pedido" id="def-pedido" obligatorio={clicksi || sinRetiro} faltante={faltante}>
                  <input id="def-pedido" name="pedido" required={clicksi || sinRetiro} maxLength={60} aria-invalid={faltante === "def-pedido" || undefined} placeholder="Ej: CS19288" className={fieldClass} />
                </Campo>
                {!sinRetiro && (<>
                <Campo etiqueta="Guía" id="def-guia" obligatorio={clicksi} faltante={faltante}>
                  <input id="def-guia" name="guia" required={clicksi} maxLength={80} aria-invalid={faltante === "def-guia" || undefined} placeholder="Ej: 900123456" className={fieldClass} />
                </Campo>
                <Campo etiqueta="Transportista o repartidor" id="def-transportista" obligatorio={clicksi} faltante={faltante}>
                  <input id="def-transportista" name="transportista" required={clicksi} maxLength={80} aria-invalid={faltante === "def-transportista" || undefined} placeholder="Ej: Servientrega" className={fieldClass} />
                </Campo>
                <Campo etiqueta="Fecha de la devolución" id="def-fecha" obligatorio={clicksi} faltante={faltante}>
                  <input id="def-fecha" name="fecha_devolucion" type="date" required={clicksi} aria-invalid={faltante === "def-fecha" || undefined} className={fieldClass} />
                </Campo>
                </>)}
              </div>
              {clicksi && !sinRetiro && (
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" name="culpa_nuestra" className="mt-1" />
                  <span>El daño fue por mal empaquetado nuestro (lo asume ECOMFIVE y no se le cobra a Clicksi)</span>
                </label>
              )}
            </Seccion>
          )}
          {!sinRetiro && (
          <Seccion titulo="Inventario" icono={InventarioIcon}>
            <Campo etiqueta="Bodega" id="def-bodega">
              <select id="def-bodega" name="bodega_id" defaultValue={bodegas[0]?.id ?? ""} className={fieldClass}>
                <option value="">Sin bodega</option>
                {bodegas.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.nombre}
                  </option>
                ))}
              </select>
            </Campo>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="marcar" checked={marcar} onChange={(e) => setMarcar(e.target.checked)} className="mt-1" />
              <span>
                {fuera
                  ? "Descontarlas del inventario de esa bodega (salen del físico y del disponible). Desmárcalo si ya las descontaste con una salida o una corrección."
                  : "Sacarlas del disponible de esa bodega (pasan a dañadas). Desmárcalo si ya las marcaste o si la devolución no volvió a entrar al inventario."}
              </span>
            </label>
          </Seccion>
          )}
        </>
      )}
    </FichaCrear>
  );
}
