"use client";

import type { SugeridoCompra } from "@/lib/compras/desde-filtro";
import { CodigosProducto } from "@/components/ui/codigos-producto";
import { startTransition, useCallback, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CompetenciaDesplegable, FotoAmpliable } from "@/components/competencia/piezas-competencia";
import { BotonBarra } from "@/components/panel/piezas-panel";
import { CampoSkuMaestro, ProveedorSkusMaestros, type OpcionSkuMaestro } from "@/components/ui/selector-sku-maestro";
import { Seccion } from "@/components/ui/seccion-ficha";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { formatearFecha } from "@/lib/formato";
import { ProductoIcon } from "@/lib/nav-icons";
import { pedirPendienteDe, type PedirPendiente } from "./pedir-pendiente-actions";
import { actualizarProductoCompra, agregarProductoCompra, obtenerProductosCompra, productosComprables, quitarProductoCompra, type ItemCompra, type ProductoComprable } from "./actions";
import { useConfirmarProductoActivo } from "./confirmar-producto-activo";
import { usd } from "./calculos-compras";
import { aNumero, CamposCosto, claseNumero, DECIMALES_UNITARIO, redondear, useCosto } from "./costo-linea";
import { useRestricciones } from "./restricciones-contexto";
import { campoEditable, campoOculto } from "./permisos-compras";

/**
 * Una línea de la orden: lo pedido y el costo (unitario o total) se editan en el lugar, en cualquier momento (también con la
 * compra cerrada), y se guardan al salir del campo, con «Guardando…» y «✓ Guardado» a la vista.
 */
function FilaItem({
  item,
  puedeEscribir,
  alCambiar,
  alEscribir,
}: {
  item: ItemCompra;
  puedeEscribir: boolean;
  alCambiar: () => void;
  /** Lo que se ve escrito ahora (aunque no se haya guardado), para el total de la orden en vivo. */
  alEscribir: (id: string, vivo: { cantidad: number; subtotal: number | null }) => void;
}) {
  const { mostrarToast } = useToast();
  // El costo es dinero de la compra: sin ver el monto no se ven los costos, y sin poder editarlo se ven pero no se cambian.
  const restricciones = useRestricciones();
  const verCostos = !campoOculto(restricciones, "monto");
  const editarCostos = campoEditable(restricciones, "monto");
  const [cantidad, setCantidad] = useState(String(item.cantidadPedida));
  const n = Number(cantidad);
  const costo = useCosto(n, item.costoUnitario);
  const subtotalVivo = aNumero(costo.total);
  useEffect(() => {
    alEscribir(item.id, { cantidad: Number.isFinite(n) ? n : 0, subtotal: subtotalVivo });
    // `alEscribir` es estable (setState del padre); lo que importa es lo escrito.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, n, subtotalVivo]);
  const [pendiente, start] = useTransition();
  const [guardado, setGuardado] = useState(false);
  // Al volver a escribir, el «✓ Guardado» se quita hasta el próximo guardado.
  const [escrito, setEscrito] = useState(`${cantidad}|${costo.unitario}|${costo.total}`);
  const ahora = `${cantidad}|${costo.unitario}|${costo.total}`;
  if (ahora !== escrito) {
    setEscrito(ahora);
    if (guardado) setGuardado(false);
  }
  const recibido = item.cantidadRecibida !== null;

  function guardar() {
    const u = costo.valorUnitario;
    if (n === item.cantidadPedida && u === item.costoUnitario) return;
    start(async () => {
      const r = await actualizarProductoCompra(item.id, n, u === null ? null : redondear(u, DECIMALES_UNITARIO));
      if (r.error) {
        mostrarToast(r.error, "destructive");
        setCantidad(String(item.cantidadPedida));
        costo.reiniciar(item.costoUnitario, item.cantidadPedida);
      } else {
        mostrarToast(`${item.codigo}: cambio guardado`);
        setGuardado(true);
        alCambiar();
      }
    });
  }

  function quitar() {
    if (!confirm(`¿Quitar ${item.codigo} · ${item.nombre} de la compra?`)) return;
    start(async () => {
      const r = await quitarProductoCompra(item.id);
      if (r.error) mostrarToast(r.error, "destructive");
      else alCambiar();
    });
  }

  return (
    <li className="flex flex-col gap-2 rounded-lg border border-border p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-3">
          <FotoAmpliable url={item.foto} nombre={item.nombre} />
          <div className="min-w-0">
          <p className="m-0 text-sm font-medium">
            <span className="mr-1.5 text-muted-foreground">{item.codigo}</span>
            {item.nombre}
          </p>
          <CodigosProducto numero={item.numero} barras={item.barras} className="block" />
          <p className="m-0 text-xs text-muted-foreground">
            Lote #{item.loteNumero}
            {item.origen === "clickup" ? " · de ClickUp" : ""}
            {recibido ? ` · recibido ${item.cantidadRecibida} u.${item.fechaRecepcion ? ` el ${formatearFecha(item.fechaRecepcion)}` : ""}` : ""}
            {recibido && Number(item.cantidadRecibida) < item.cantidadPedida ? ` · faltaron ${item.cantidadPedida - Number(item.cantidadRecibida)} u.` : ""}
          </p>
          </div>
        </div>
        <span className="flex shrink-0 items-center gap-3">
          {pendiente ? (
            <span className="text-xs text-muted-foreground">Guardando…</span>
          ) : (
            guardado && <span className="text-xs text-success">✓ Guardado</span>
          )}
          {puedeEscribir && !recibido && (
            <button type="button" onClick={quitar} disabled={pendiente} className={`text-xs text-muted-foreground hover:text-destructive ${anilloFoco}`}>
              Quitar
            </button>
          )}
        </span>
      </div>
      <div className="flex flex-wrap items-end gap-3 text-xs">
        <label className="flex flex-col gap-1">
          <span className="text-muted-foreground">Unidades</span>
          <input
            type="number"
            min={1}
            step={1}
            inputMode="numeric"
            value={cantidad}
            disabled={!puedeEscribir || pendiente}
            onChange={(e) => {
              setCantidad(e.target.value);
              costo.conCantidad(Number(e.target.value));
            }}
            onBlur={guardar}
            className={claseNumero}
          />
        </label>
        {verCostos && <CamposCosto costo={costo} deshabilitado={!puedeEscribir || pendiente || !editarCostos} alSalir={guardar} />}
      </div>
      <CompetenciaDesplegable skuId={item.skuId} nombre={item.nombre} />
    </li>
  );
}

/**
 * Los productos de una orden de compra, de la ficha de producto: cada línea con lo pedido y su costo (se escribe el unitario
 * o el total y el otro se calcula), su número de lote en el país de la compra (Lote #1, #2… se sigue solo) y, al final, el
 * total de la orden (unidades y monto). La QTY Total y el Monto Total de la compra salen de aquí. Un producto con variantes
 * pide la cantidad de cada variante; uno en Test, pasarlo a Activo. Solo compras de país: Importadora compra para clientes.
 * Con `incrustado` se dibuja dentro del formulario de la compra (ver `FormularioCompra`): guarda sus propios cambios, no
 * los de la compra. Sin `compraId` (una compra que todavía no se crea) las líneas quedan en borrador y viajan con «Crear
 * compra» en el campo oculto `productos`: es el mismo bloque, en el mismo lugar que en la ficha.
 */
export function ProductosCompra({
  compraId,
  puedeEscribir,
  incrustado = false,
  alCambiarBorrador,
  sugerido = null,
}: {
  compraId: string | null;
  puedeEscribir: boolean;
  incrustado?: boolean;
  /** Compra nueva: cuántas líneas lleva el borrador (la QTY y el monto saldrán de ellas). */
  alCambiarBorrador?: (lineas: number) => void;
  /** Compra nueva desde Compras › Reponer: deja elegidos este producto y esta cantidad (se agregan con «Agregar»). */
  sugerido?: SugeridoCompra | null;
}) {
  const borrador = compraId === null;
  const [lineasBorrador, setLineasBorrador] = useState<{ skuId: string; codigo: string; nombre: string; foto: string | null; cantidad: number; costoUnitario: number | null }[]>([]);
  useEffect(() => {
    alCambiarBorrador?.(lineasBorrador.length);
  }, [lineasBorrador.length, alCambiarBorrador]);
  const { mostrarToast } = useToast();
  const { confirmar, dialogo } = useConfirmarProductoActivo();
  const [datos, setDatos] = useState<{ items: ItemCompra[]; productos: ProductoComprable[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [elegido, setElegido] = useState<OpcionSkuMaestro | null>(null);
  const [cantidad, setCantidad] = useState("");
  // Los países donde se decidió «Pedir» el producto elegido y todavía no se compró (Producto › Dónde se vende).
  const [porPedir, setPorPedir] = useState<PedirPendiente[]>([]);
  const elegidoId = elegido?.id ?? null;
  useEffect(() => {
    let vigente = true;
    if (!elegidoId) {
      setPorPedir([]);
      return;
    }
    void pedirPendienteDe(elegidoId)
      .then((r) => vigente && setPorPedir(r.paises))
      .catch(() => vigente && setPorPedir([]));
    return () => {
      vigente = false;
    };
  }, [elegidoId]);
  // Cantidades por variante cuando el producto elegido tiene variantes.
  const [porVariante, setPorVariante] = useState<Record<string, string>>({});
  const [pendiente, start] = useTransition();
  const router = useRouter();
  // Lo escrito en cada línea (antes de guardar), para que el total de la orden cambie mientras se escribe.
  const [vivo, setVivo] = useState<Record<string, { cantidad: number; subtotal: number | null }>>({});
  const alEscribir = useCallback((id: string, v: { cantidad: number; subtotal: number | null }) => setVivo((x) => ({ ...x, [id]: v })), []);

  const items = datos?.items ?? [];
  const yaEstan = new Set([...items.map((i) => i.skuId), ...lineasBorrador.map((l) => l.skuId)]);
  const variantesElegido = elegido ? (datos?.productos ?? []).filter((p) => p.padreId === elegido.id) : [];
  // La cantidad de la línea nueva: la escrita, o la suma de las variantes (el costo total se reparte entre todas).
  const cantidadNueva = variantesElegido.length ? variantesElegido.reduce((s, v) => s + (Number(porVariante[v.id]) || 0), 0) : Number(cantidad) || 0;
  // Desde Filtro de productos: el costo unitario ya cotizado (si lo hay) queda escrito.
  const costoNuevo = useCosto(cantidadNueva, compraId === null ? (sugerido?.costo ?? null) : null);
  const reiniciarCosto = costoNuevo.reiniciar;

  const cargar = useCallback(async () => {
    const r = compraId ? await obtenerProductosCompra(compraId) : await productosComprables().then((x) => ("error" in x ? x : { items: [] as ItemCompra[], productos: x.productos }));
    if ("error" in r) setError(r.error);
    else {
      setError(null);
      setDatos(r);
      const p = sugerido ? r.productos.find((x) => x.id === sugerido.skuId) : undefined;
      if (p && !compraId) {
        setElegido(p);
        setCantidad(sugerido!.cantidad > 0 ? String(sugerido!.cantidad) : "");
        if (sugerido!.costo) reiniciarCosto(sugerido!.costo, sugerido!.cantidad);
      }
    }
    // `reiniciarCosto` solo usa los setters del costo (estables): no hace falta volver a cargar cuando cambia.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compraId, sugerido]);

  /** Después de un cambio: recarga las líneas y refresca la tabla de Compras en segundo plano (sin bloquear). */
  const trasCambio = useCallback(async () => {
    await cargar();
    startTransition(() => router.refresh());
  }, [cargar, router]);

  useEffect(() => {
    // Carga al abrir la compra (o al pasar a otra).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void cargar();
  }, [cargar]);

  function limpiar() {
    setElegido(null);
    setCantidad("");
    setPorVariante({});
    costoNuevo.reiniciar(null, 0);
  }

  async function agregar() {
    if (!elegido || !datos) return;
    const producto = datos.productos.find((p) => p.id === elegido.id);
    if (!producto) return;
    // Con variantes: se agrega cada variante que tenga cantidad (el padre no se compra: no lleva stock).
    const hijas = datos.productos.filter((p) => p.padreId === producto.id);
    const pares: [ProductoComprable, number][] = hijas.length
      ? hijas.map((h) => [h, Number(porVariante[h.id] || 0)] as [ProductoComprable, number]).filter(([, n]) => n !== 0)
      : [[producto, Number(cantidad)]];
    if (pares.length === 0) return mostrarToast("Escribe la cantidad de al menos una variante.", "destructive");
    if (pares.some(([, n]) => !Number.isInteger(n) || n <= 0)) return mostrarToast("Las cantidades deben ser números enteros mayores que cero.", "destructive");
    const unitario = costoNuevo.valorUnitario === null ? null : redondear(costoNuevo.valorUnitario, DECIMALES_UNITARIO);
    for (const [p] of pares) if (!(await confirmar(p))) return;
    if (borrador) {
      setLineasBorrador((x) => [...x, ...pares.map(([p, n]) => ({ skuId: p.id, codigo: p.codigo, nombre: p.nombre, foto: p.foto, cantidad: n, costoUnitario: unitario }))]);
      limpiar();
      return;
    }
    start(async () => {
      for (const [p, n] of pares) {
        const r = await agregarProductoCompra(compraId!, p.id, n, unitario);
        if (r.error) {
          mostrarToast(`${p.codigo}: ${r.error}`, "destructive");
          break;
        }
      }
      limpiar();
      await trasCambio();
    });
  }

  // El total de la orden, con lo que está escrito ahora en cada línea (guardado o no) y la línea por agregar.
  const restriccionesBloque = useRestricciones();
  const verCostos = !campoOculto(restriccionesBloque, "monto");
  const editarCostos = campoEditable(restriccionesBloque, "monto");
  const lineaVivo = (i: ItemCompra) => vivo[i.id] ?? { cantidad: i.cantidadPedida, subtotal: i.costoUnitario !== null ? redondear(i.costoUnitario * i.cantidadPedida, 2) : null };
  const nuevaSubtotal = aNumero(costoNuevo.total);
  const hayNueva = !!elegido && cantidadNueva > 0;
  const subtotalBorrador = (l: (typeof lineasBorrador)[number]) => (l.costoUnitario === null ? null : redondear(l.costoUnitario * l.cantidad, 2));
  const unidades = items.reduce((s, i) => s + lineaVivo(i).cantidad, 0) + lineasBorrador.reduce((s, l) => s + l.cantidad, 0) + (hayNueva ? cantidadNueva : 0);
  const monto =
    items.reduce((s, i) => s + (lineaVivo(i).subtotal ?? 0), 0) +
    lineasBorrador.reduce((s, l) => s + (subtotalBorrador(l) ?? 0), 0) +
    (hayNueva && nuevaSubtotal !== null ? nuevaSubtotal : 0);
  const sinCosto = items.filter((i) => lineaVivo(i).subtotal === null).length + lineasBorrador.filter((l) => l.costoUnitario === null).length;
  const totalLineas = items.length + lineasBorrador.length;
  // Se busca el producto (o el padre); las variantes se piden al elegirlo.
  const opciones: OpcionSkuMaestro[] = (datos?.productos ?? []).filter((p) => !p.padreId && !yaEstan.has(p.id)).map((p) => ({ id: p.id, codigo: p.codigo, nombre: p.nombre, estado: p.clase === "test" || p.clase === "inactivo" ? p.clase : p.estado, numero: p.numero, barras: p.barras, foto: p.foto }));
  const listo = !!elegido && cantidadNueva > 0;

  // Incrustado (dentro del bloque «Compra» del formulario, bajo Etiquetas) va entre dos líneas, sin el margen de una sección
  // aparte; suelto (a solo lectura, al final de la ficha) es una sección propia.
  return (
    <div className={incrustado ? "border-y border-border py-4" : "border-t border-border p-5"}>
      <Seccion icono={ProductoIcon} titulo="Productos">
        {error && (
          <p role="alert" className="m-0 text-sm text-destructive">
            {error}
          </p>
        )}
        {!datos && !error && <p className="m-0 text-sm text-muted-foreground">Cargando…</p>}
        {borrador && <input type="hidden" name="productos" value={JSON.stringify(lineasBorrador.map((l) => ({ sku: l.skuId, cantidad: l.cantidad, costo: l.costoUnitario })))} />}
        {datos && totalLineas === 0 && (
          <p className="m-0 text-sm text-muted-foreground">Todavía no tiene productos de la ficha{puedeEscribir ? ": búscalos abajo." : "."}</p>
        )}
        {lineasBorrador.length > 0 && (
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {lineasBorrador.map((l) => (
              <li key={l.skuId} className="flex flex-col gap-2 rounded-lg border border-border p-3">
                <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-start gap-3 text-sm">
                <FotoAmpliable url={l.foto} nombre={l.nombre} />
                <div className="min-w-0">
                  <p className="m-0 font-medium">
                    <span className="mr-1.5 text-muted-foreground">{l.codigo}</span>
                    {l.nombre}
                  </p>
                  <p className="m-0 text-xs text-muted-foreground tabular-nums">
                    {l.cantidad.toLocaleString("es-PA")} u.
                    {verCostos ? (l.costoUnitario !== null ? ` · ${usd(l.costoUnitario)} c/u · ${usd(subtotalBorrador(l) ?? 0)}` : " · sin costo") : ""}
                  </p>
                </div>
                </div>
                <button
                  type="button"
                  onClick={() => setLineasBorrador((x) => x.filter((y) => y.skuId !== l.skuId))}
                  className={`shrink-0 text-xs text-muted-foreground hover:text-destructive ${anilloFoco}`}
                >
                  Quitar
                </button>
                </div>
                <CompetenciaDesplegable skuId={l.skuId} nombre={l.nombre} />
              </li>
            ))}
          </ul>
        )}
        {items.length > 0 && (
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {items.map((i) => (
              <FilaItem key={i.id} item={i} puedeEscribir={puedeEscribir} alCambiar={() => void trasCambio()} alEscribir={alEscribir} />
            ))}
          </ul>
        )}
        {puedeEscribir && datos && (
          <ProveedorSkusMaestros opciones={opciones}>
            <div className="flex flex-col gap-3 rounded-lg border border-dashed border-border p-3">
              <p className="m-0 text-xs font-medium">Agregar producto</p>
              <label className="flex flex-col gap-1 text-xs">
                <span className="text-muted-foreground">Producto</span>
                <CampoSkuMaestro
                  valor={elegido?.id ?? null}
                  alCambiar={(s) => {
                    setElegido(s);
                    setPorVariante({});
                  }}
                  etiquetaAria="Producto a agregar"
                  placeholder="Código o nombre del producto"
                />
              </label>
              {porPedir.length > 0 && (
                <p role="status" className="m-0 rounded-md bg-primario-suave px-2.5 py-1.5 text-xs text-primario">
                  <b>Marcado para pedir</b> en {porPedir.map((x) => `${x.nombre}${x.cantidad ? ` (${x.cantidad.toLocaleString("es-PA")} u.)` : ""}`).join(", ")}. Si esta compra es de otro país, revisa que sea la correcta.
                </p>
              )}
              {variantesElegido.length > 0 && (
                <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
                  <legend className="mb-1 text-xs text-muted-foreground">Cantidad por variante (deja vacías las que no se compran):</legend>
                  {variantesElegido.map((v) => {
                    const ya = yaEstan.has(v.id);
                    return (
                      <label key={v.id} className="flex items-center gap-2 text-xs">
                        <span className="w-28 shrink-0 font-medium">{v.codigo}</span>
                        <span className="min-w-0 flex-1 truncate text-muted-foreground">{v.opciones ? Object.values(v.opciones).join(" / ") : v.nombre}</span>
                        {ya ? (
                          <span className="text-muted-foreground">ya está en la compra</span>
                        ) : (
                          <input
                            type="number"
                            min={1}
                            step={1}
                            inputMode="numeric"
                            aria-label={`Cantidad de ${v.codigo}`}
                            value={porVariante[v.id] ?? ""}
                            onChange={(e) => {
                              const siguiente = { ...porVariante, [v.id]: e.target.value };
                              setPorVariante(siguiente);
                              costoNuevo.conCantidad(variantesElegido.reduce((s, x) => s + (Number(siguiente[x.id]) || 0), 0));
                            }}
                            className={claseNumero}
                          />
                        )}
                      </label>
                    );
                  })}
                </fieldset>
              )}
              <div className="flex flex-wrap items-end gap-3 text-xs">
                {variantesElegido.length === 0 ? (
                  <label className="flex flex-col gap-1">
                    <span className="text-muted-foreground">Unidades</span>
                    <input
                      type="number"
                      min={1}
                      step={1}
                      inputMode="numeric"
                      value={cantidad}
                      onChange={(e) => {
                        setCantidad(e.target.value);
                        costoNuevo.conCantidad(Number(e.target.value));
                      }}
                      className={claseNumero}
                    />
                  </label>
                ) : (
                  <p className="m-0 pb-2 text-muted-foreground">Unidades: {cantidadNueva.toLocaleString("es-PA")}</p>
                )}
                {verCostos && <CamposCosto costo={costoNuevo} deshabilitado={!editarCostos} />}
                <BotonBarra principal disabled={!listo || pendiente} onClick={() => void agregar()} className="ml-auto">
                  {pendiente ? "Agregando…" : "Agregar a la orden"}
                </BotonBarra>
              </div>
            </div>
          </ProveedorSkusMaestros>
        )}
        {(totalLineas > 0 || hayNueva) && (
          <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-lg bg-muted px-3 py-2" role="status">
            <span className="text-sm font-medium">
              Total de la orden · {totalLineas + (hayNueva ? 1 : 0)} producto{totalLineas + (hayNueva ? 1 : 0) === 1 ? "" : "s"} · {unidades.toLocaleString("es-PA")} u.
            </span>
            {verCostos && <span className="text-base font-semibold tabular-nums">{usd(monto)}</span>}
            {hayNueva && (
              <span className="w-full text-xs text-muted-foreground">Incluye la línea que estás agregando: pulsa «Agregar a la orden» para {borrador ? "sumarla" : "guardarla"}.</span>
            )}
            {borrador && lineasBorrador.length > 0 && <span className="w-full text-xs text-muted-foreground">Se guardan al pulsar «Crear compra».</span>}
            {verCostos && sinCosto > 0 && (
              <span className="w-full text-xs text-warning">
                {sinCosto} producto{sinCosto === 1 ? "" : "s"} sin costo: no {sinCosto === 1 ? "suma" : "suman"} al total.
              </span>
            )}
          </div>
        )}
      </Seccion>
      {dialogo}
    </div>
  );
}
