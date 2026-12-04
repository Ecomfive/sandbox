"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { BloqueCompetencia, FotoAmpliable } from "@/components/competencia/piezas-competencia";
import { CambioPrecioPlataforma } from "@/components/publicaciones/cambio-precio-plataforma";
import { CodigosProducto } from "@/components/ui/codigos-producto";
import { usePuedeAbrir } from "@/components/modulos-contexto";
import { Badge } from "@/components/ui/badge";
import { BotonAccion } from "@/components/ui/boton-accion";
import { Button } from "@/components/ui/button";
import { labelClassSm } from "@/components/ui/field";
import { Seccion } from "@/components/ui/seccion-ficha";
import { CampoSkuMaestro, type OpcionSkuMaestro } from "@/components/ui/selector-sku-maestro";
import { SkuCopiable } from "@/components/ui/sku-copiable";
import { useToast } from "@/components/ui/toast";
import { Ventana } from "@/components/ui/ventana";
import { ApagarIcon, CandadoAbiertoIcon, ComprasIcon, DropIcon, EstadoIcon, EtiquetaIcon, InteligenciaIcon, InventarioIcon, MargenIcon, PapeleraIcon, ProductoIcon, ReactivarIcon, VentasIcon } from "@/lib/nav-icons";
import { formatearFechaHora } from "@/lib/formato";
import { accionDeEstado, ETIQUETA_ESTADO_DROP, motivoAccesoPrivado, motivoCambioEstado, motivoEliminar, motivoGestionarInventario, motivoLiquidacion } from "@/lib/publicaciones-drop/acciones";
import { formatoEnDolares, formatoMonto, type MonedaPublicaciones } from "@/lib/publicaciones/moneda";
import { MARGEN_BAJO } from "@/lib/publicaciones/publicacion";
import { ETIQUETA_SUGERENCIA, type TipoSugerencia } from "@/lib/publicaciones/vincular";
import { BotonAccionApagado } from "../publicaciones-dropi/boton-icono-fila";
import { AvisoEnCamino } from "../publicaciones-dropi/ventas-publicacion";
import { ComprasProducto } from "../producto/compras-producto";
import { EnCaminoProducto } from "../producto/en-camino-producto";
import { FichaProductoEmbebida } from "../producto/ficha-producto-embebida";
import { guardarCostoManualDrop, guardarIdDrop, vincularPublicacionDrop } from "./actions";
import { DialogoAccesoPrivado, DialogoSolicitudInventario } from "./dialogos-fila-drop";
import { stockDrop, type FilaPublicacionDrop, type ProductoDrop } from "./def-publicaciones-drop";
import { InsigniaConectadoDrop } from "./insignia-conectado-drop";
import { plataformasDePais } from "@/lib/plataformas";
import { VentasPlataformasProducto } from "../producto/ventas-plataformas-producto";

const AVISO_SIN_CONEXION = "Todavía no se escribe en Drop desde el sistema: por ahora solo se leen sus publicaciones. Hazlo en Drop.";
const urlDrop = (p: FilaPublicacionDrop) => `https://app.soydrop.com/vendor/products/details/${p.dropInterno}/inventory`;
const fecha = (iso: string | null) => (iso ? formatearFechaHora(iso) : "—");

/**
 * El «ID en Drop» de la ficha (17 nov 2026): lo que Drop muestra o, si la lista no trae un ID general (los productos con variantes solo lo traen por variante), el que se anota a mano con el lápiz. Vacío lo quita.
 */
function IdEnDrop({ p, puedeEscribir }: { p: FilaPublicacionDrop; puedeEscribir: boolean }) {
  const { mostrarToast } = useToast();
  const [editando, setEditando] = useState(false);
  const [valor, setValor] = useState(p.idDrop);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, empezar] = useTransition();
  function guardar() {
    setError(null);
    empezar(async () => {
      const r = await guardarIdDrop(p.id, valor).catch(() => ({ error: "No se pudo guardar. Inténtalo de nuevo." }));
      if ("error" in r) return setError(r.error);
      setValor(r.codigo ?? "");
      setEditando(false);
      mostrarToast(r.codigo ? "ID guardado." : "Se quitó el ID.");
    });
  }
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className={labelClassSm}>ID en Drop</span>
      {editando ? (
        <span className="flex flex-wrap items-center gap-1.5">
          <input
            aria-label="ID del producto en Drop"
            value={valor}
            maxLength={16}
            disabled={pendiente}
            autoFocus
            onChange={(e) => setValor(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") guardar();
              if (e.key === "Escape") {
                setValor(p.idDrop);
                setEditando(false);
              }
            }}
            placeholder="Ej: ID-ABCDE"
            className="h-8 w-36 rounded-md border border-border bg-card px-2 text-sm uppercase tabular-nums"
          />
          <Button type="button" variant="secondary" disabled={pendiente} onClick={guardar} className="h-8 px-3 text-xs">
            Guardar
          </Button>
          <Button type="button" variant="secondary" disabled={pendiente} onClick={() => { setValor(p.idDrop); setEditando(false); setError(null); }} className="h-8 px-3 text-xs">
            Cancelar
          </Button>
        </span>
      ) : (
        <span className="flex items-center gap-2">
          <span className="text-sm tabular-nums">{valor || "Drop no le muestra ID"}</span>
          {puedeEscribir && (
            <button type="button" onClick={() => setEditando(true)} className="rounded-md border border-border-control bg-card px-2 py-0.5 text-xs font-medium hover:bg-muted">
              {valor ? "Cambiar" : "Anotar el ID"}
            </button>
          )}
        </span>
      )}
      {error && (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      )}
      {!valor && !editando && puedeEscribir && <span className="text-xs text-muted-foreground">Un producto con variantes no trae ID en la lista de Drop: anótalo desde su página en Drop.</span>}
    </div>
  );
}

/** Un producto de Producto: su foto, el SKU (se copia con un clic) y el nombre, como en la ficha de Dropi. */
function Producto({ sku, pequeño = false }: { sku: ProductoDrop; pequeño?: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <FotoAmpliable url={sku.foto} nombre={sku.codigo} tam={pequeño ? "h-8 w-8" : "h-10 w-10"} />
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-sm font-medium">
          {sku.nombre}
          {sku.tipo === "combo" && " · compuesto"}
        </span>
        <SkuCopiable codigo={sku.codigo} className="font-mono text-xs font-semibold" />
        <CodigosProducto numero={sku.numero} barras={sku.barras} />
      </span>
    </span>
  );
}

/** Un monto en la moneda de Drop con su valor en dólares en pequeño. */
function Monto({ valor, moneda }: { valor: number | null; moneda: MonedaPublicaciones }) {
  const usd = formatoEnDolares(valor, moneda);
  return (
    <>
      {formatoMonto(valor, moneda)}
      {usd && <span className="ml-1 text-xs font-normal text-muted-foreground">{usd}</span>}
    </>
  );
}

/**
 * «Producto vinculado (SKU)» de la ficha de Drop, como el de Dropi: el producto de Producto de esta publicación, o la sugerencia de la lectura con «Vincular»
 * (y «Vincular y siguiente»), y un buscador para elegir otro. Guarda al instante.
 */
function VinculoSkuDrop({ p, puedeEscribir, siguiente, alAbrirProducto }: { p: FilaPublicacionDrop; puedeEscribir: boolean; siguiente?: () => void; alAbrirProducto: (id: string) => void }) {
  const { mostrarToast } = useToast();
  const puedeAbrirProducto = usePuedeAbrir("producto");
  const [pendiente, empezar] = useTransition();
  const [elegido, setElegido] = useState<OpcionSkuMaestro | null>(null);
  const [cambiando, setCambiando] = useState(false);

  const vincular = (skuId: string | null, despues?: () => void) =>
    empezar(async () => {
      const r = await vincularPublicacionDrop(p.id, skuId).catch(() => ({ error: "No se pudo guardar el vínculo." }));
      if ("error" in r) return mostrarToast(r.error, "destructive");
      mostrarToast(skuId ? "Publicación vinculada" : "Vínculo quitado");
      setElegido(null);
      setCambiando(false);
      despues?.();
    });

  const buscador = puedeEscribir && (
    <div className="flex flex-wrap items-center gap-2">
      <CampoSkuMaestro valor={elegido?.id ?? null} alCambiar={setElegido} etiquetaAria="Buscar otro producto de Producto" placeholder="Buscar otro producto por SKU o nombre" claseContenedor="min-w-0 flex-1" />
      <Button type="button" variant="secondary" className="!px-3 !py-1.5 text-xs" disabled={!elegido || pendiente} onClick={() => elegido && vincular(elegido.id)}>
        Vincular
      </Button>
    </div>
  );

  if (p.producto && !cambiando)
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Producto sku={p.producto} />
        <span className="flex gap-1.5">
          {puedeAbrirProducto && (
            <Link
              href={`/producto?abrir=${p.producto.id}`}
              onClick={(e) => {
                // Con Ctrl, Cmd, Mayús o clic central sigue siendo un enlace: abre la ficha exacta en otra pestaña.
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                e.preventDefault();
                alAbrirProducto(p.producto!.id);
              }}
              className="rounded-md border border-azul/30 bg-azul-soft px-3 py-1.5 text-xs font-medium text-azul hover:border-azul"
            >
              Abrir en Producto
            </Link>
          )}
          {puedeEscribir && (
            <>
              <Button type="button" variant="secondary" className="!px-3 !py-1.5 text-xs" disabled={pendiente} onClick={() => setCambiando(true)}>
                Cambiar
              </Button>
              <Button type="button" variant="ghost" className="text-xs" disabled={pendiente} onClick={() => vincular(null)}>
                Quitar vínculo
              </Button>
            </>
          )}
        </span>
      </div>
    );

  const tipo = (p.sugerencia ?? "ninguno") as TipoSugerencia;
  return (
    <div className="flex flex-col gap-3">
      {p.sugerido && (
        <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/50 p-3">
          <p className="text-xs text-muted-foreground">
            {ETIQUETA_SUGERENCIA[tipo] ?? "Sugerido"}: {tipo === "seguro" ? "una publicación de Dropi del país con el mismo nombre, o el mismo nombre en Producto" : "el nombre o la foto se parecen"}.
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Producto sku={p.sugerido} />
            {puedeEscribir && (
              <span className="flex gap-1.5">
                <Button type="button" className="!px-3 !py-1.5 text-xs" disabled={pendiente} onClick={() => vincular(p.sugerido!.id)}>
                  Vincular
                </Button>
                {siguiente && (
                  <Button type="button" variant="secondary" className="!px-3 !py-1.5 text-xs" disabled={pendiente} onClick={() => vincular(p.sugerido!.id, siguiente)}>
                    Vincular y siguiente
                  </Button>
                )}
              </span>
            )}
          </div>
        </div>
      )}
      {!p.sugerido && <p className="text-sm text-muted-foreground">{tipo === "varios" ? "Hay varios productos parecidos: búscalo abajo." : "No se encontró un producto parecido en Producto."}</p>}
      {buscador}
      {cambiando && (
        <Button type="button" variant="ghost" className="w-fit text-xs" onClick={() => setCambiando(false)}>
          Cancelar
        </Button>
      )}
    </div>
  );
}

/**
 * La ficha de una publicación de Drop (3 nov 2026, pedido de Hernán: «copia la de Dropi»): se abre a la derecha al tocar una fila, con la misma forma que la de
 * Gestión de IDs Dropi. Arriba, los mismos botones de la fila (los que Drop no tiene van apagados y dicen por qué; los demás todavía no escriben en Drop). Debajo:
 * Producto vinculado (con la sugerencia y «Vincular»), otras publicaciones de Drop del mismo producto, Producto (foto, nombre, ID y SKU de Drop, conexión),
 * Estado, Precio y margen, Stock, En camino, Competencia y Compras del producto. Los datos de Drop no se editan aquí: se leen de Drop.
 */
/**
 * El costo de producto (10 nov 2026, `costoDrop`): el de Gestión de IDs Dropi del país, el de otra variante del mismo producto o, si no hay ninguno, uno escrito a mano
 * aquí (migración 0267). El campo solo sale cuando no hay costo en Dropi.
 */
function CostoProductoDrop({ p, moneda, puedeEscribir }: { p: FilaPublicacionDrop; moneda: MonedaPublicaciones; puedeEscribir: boolean }) {
  const { mostrarToast } = useToast();
  const [valor, setValor] = useState(p.costoOrigen === "manual" && p.costo !== null ? String(p.costo) : "");
  const deCompras = p.costoOrigen === "compras" && p.costo !== null;
  const [pendiente, empezar] = useTransition();
  const editable = puedeEscribir && !!p.producto && (p.costoOrigen === null || p.costoOrigen === "manual" || p.costoOrigen === "compras");
  const nota = !p.producto
    ? "Vincula el producto para verlo"
    : p.costoOrigen === "dropi"
      ? "El de su producto en Gestión de IDs Dropi"
      : p.costoOrigen === "variante"
        ? `El de la variante ${p.costoDe} en Gestión de IDs Dropi`
        : p.costoOrigen === "manual"
          ? "Escrito a mano: su producto no tiene costo en Gestión de IDs Dropi"
          : p.costoOrigen === "compras"
            ? `De Compras: ${p.costoDe}, pasado a la moneda de Drop. Escribe otro si no es ese`
            : "Su producto no tiene costo en Gestión de IDs Dropi: escríbelo aquí";
  function guardar() {
    const t = valor.trim().replace(",", ".");
    const n = t === "" ? null : Number(t);
    if (n !== null && (!Number.isFinite(n) || n < 0)) return mostrarToast("Escribe un costo válido.", "destructive");
    empezar(async () => {
      const r = await guardarCostoManualDrop(p.id, n).catch(() => ({ error: "No se pudo guardar. Inténtalo de nuevo." }));
      if ("error" in r) return mostrarToast(r.error, "destructive");
      mostrarToast(n === null ? "Se quitó el costo escrito a mano." : "Costo guardado.");
    });
  }
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className={labelClassSm}>Costo de producto</span>
      {editable ? (
        <span className="flex items-center gap-1.5">
          <input
            type="number"
            min="0"
            step="0.01"
            inputMode="decimal"
            aria-label="Costo de producto escrito a mano"
            value={valor}
            disabled={pendiente}
            onChange={(e) => setValor(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && guardar()}
            placeholder={deCompras ? String(p.costo) : moneda.moneda}
            className="h-8 w-28 rounded-md border border-border bg-card px-2 text-right text-sm tabular-nums"
          />
          <Button type="button" variant="secondary" disabled={pendiente} onClick={guardar} className="h-8 px-3 text-xs">
            Guardar
          </Button>
        </span>
      ) : (
        <span className="text-sm tabular-nums">{p.costo === null ? "—" : <Monto valor={p.costo} moneda={moneda} />}</span>
      )}
      {editable && deCompras && (
        <span className="text-sm tabular-nums">
          <Monto valor={p.costo} moneda={moneda} />
        </span>
      )}
      <span className="text-xs text-muted-foreground">{nota}</span>
    </div>
  );
}

export function FichaPublicacionDrop({
  publicacion,
  moneda,
  codigoPais,
  nombrePais,
  puedeEscribir,
  puedeVerCompras,
  mismoProducto = [],
  alAbrirOtra,
  siguiente,
  alCerrar,
}: {
  publicacion: FilaPublicacionDrop | undefined;
  moneda: MonedaPublicaciones;
  codigoPais: string;
  nombrePais: string;
  puedeEscribir: boolean;
  /** Solo un administrador: las compras del producto vinculado (el servidor lo vuelve a comprobar). */
  puedeVerCompras: boolean;
  mismoProducto?: FilaPublicacionDrop[];
  alAbrirOtra?: (id: string) => void;
  /** Para «Vincular y siguiente». */
  siguiente?: () => void;
  alCerrar: () => void;
}) {
  const { mostrarToast } = useToast();
  const [productoAbierto, setProductoAbierto] = useState<string | null>(null);
  const [dialogo, setDialogo] = useState<"inventario" | "privado" | null>(null);
  if (!publicacion) return null;
  const p = publicacion;
  const estado = { estado: p.estado, idDrop: p.idDrop };
  const cambio = accionDeEstado(estado);
  const aviso = () => mostrarToast(AVISO_SIN_CONEXION);
  const motivoEstado = motivoCambioEstado(estado);
  const motivoBorrar = motivoEliminar(estado);
  const motivoPrivado = motivoAccesoPrivado(estado);
  const motivoInventario = motivoGestionarInventario(estado);

  return (
    <Ventana
      abierto
      alCerrar={alCerrar}
      lado="derecha"
      ancho="lg"
      titulo={
        <>
          <span className="text-sm font-medium text-muted-foreground tabular-nums">{p.idDrop || "Sin ID de Drop"}</span>
          <span className="text-lg font-semibold">{p.nombre}</span>
          {!p.conectado ? <Badge color="#e5484d">No aparece en Drop</Badge> : p.estado === "activo" ? <Badge color="#30a46c">Activa en Drop</Badge> : <Badge color="#8d8d8d">Inactiva en Drop</Badge>}
        </>
      }
    >
      {/* Los mismos botones que la fila, en su orden: solo los que Drop usa. */}
      {puedeEscribir && (
        <div className="sticky top-[var(--alto-cabecera,3.8rem)] z-[5] flex flex-wrap gap-2 border-y border-border bg-card px-5 py-3">
          {motivoPrivado === null ? (
            <BotonAccion icono={CandadoAbiertoIcon} tono="privado" onClick={() => setDialogo("privado")}>
              Dar acceso privado
            </BotonAccion>
          ) : (
            <BotonAccionApagado icono={CandadoAbiertoIcon} texto="Dar acceso privado" motivo={motivoPrivado} />
          )}
          {motivoInventario === null ? (
            <BotonAccion icono={InventarioIcon} tono="info" onClick={() => setDialogo("inventario")}>
              Gestionar inventario
            </BotonAccion>
          ) : (
            <BotonAccionApagado icono={InventarioIcon} texto="Gestionar inventario" motivo={motivoInventario} />
          )}
          {motivoEstado === null ? (
            <BotonAccion icono={cambio.accion === "inactivar" ? ApagarIcon : ReactivarIcon} tono={cambio.accion === "inactivar" ? "peligro" : "exito"} onClick={aviso}>
              {cambio.accion === "inactivar" ? "Inactivar en Drop" : "Activar en Drop"}
            </BotonAccion>
          ) : (
            <BotonAccionApagado icono={ApagarIcon} texto={cambio.accion === "inactivar" ? "Inactivar en Drop" : "Activar en Drop"} motivo={motivoEstado} />
          )}
          <BotonAccionApagado icono={EtiquetaIcon} texto="Poner en liquidación" motivo={motivoLiquidacion()} />
          {motivoBorrar === null ? (
            <BotonAccion icono={PapeleraIcon} tono="alerta" onClick={aviso}>
              Eliminar en Drop
            </BotonAccion>
          ) : (
            <BotonAccionApagado icono={PapeleraIcon} texto="Eliminar en Drop" motivo={motivoBorrar} />
          )}
          <a
            href={urlDrop(p)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex h-16 w-24 shrink-0 flex-col items-center justify-center gap-1 rounded-lg border border-border bg-card px-2 py-1.5 text-center text-xs leading-tight font-bold hover:bg-muted"
          >
            <DropIcon marca aria-hidden="true" className="h-5 w-5" />
            Abrir en Drop
          </a>
        </div>
      )}
      {!p.conectado && (
        <p role="note" className="m-0 flex items-start gap-2 border-b border-border px-5 py-3 text-sm">
          <span aria-hidden="true" className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-destructive" />
          <span>
            <span className="font-semibold">Ya no aparece en Drop.</span> La última lectura que la encontró fue el {fecha(p.ultimaVez)}: se eliminó en Drop o cambió de cuenta. Se
            guarda aquí con sus datos de entonces.
          </span>
        </p>
      )}

      <div className="border-b border-border px-5 py-5">
        <Seccion icono={InventarioIcon} titulo="Producto vinculado (SKU)">
          <VinculoSkuDrop p={p} puedeEscribir={puedeEscribir} siguiente={siguiente} alAbrirProducto={setProductoAbierto} />
        </Seccion>
      </div>
      {p.producto && alAbrirOtra && mismoProducto.length > 0 && (
        <div className="border-b border-border px-5 py-5">
          <Seccion icono={ProductoIcon} titulo="Otras publicaciones de Drop del producto">
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
              {mismoProducto.map((o) => (
                <li key={o.id}>
                  <button type="button" onClick={() => alAbrirOtra(o.id)} className="flex w-full items-center justify-between gap-3 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted">
                    <span className="min-w-0 truncate">
                      <span className="text-muted-foreground tabular-nums">{o.idDrop || "Sin ID"}</span> · {o.nombre}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">{ETIQUETA_ESTADO_DROP[o.estado]}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Seccion>
        </div>
      )}

      <div className="flex min-w-0 flex-col divide-y divide-border p-5">
        <Seccion icono={ProductoIcon} titulo="Producto">
          <div className="flex gap-4">
            <FotoAmpliable url={p.fotoUrl} nombre={p.nombre} tam="h-24 w-24" />
            <div className="grid min-w-0 flex-1 gap-3">
              <div className="flex min-w-0 flex-col gap-1">
                <span className={labelClassSm}>Nombre en Drop</span>
                <span className="text-sm font-medium">{p.nombre}</span>
              </div>
              <div className="flex">
                <InsigniaConectadoDrop conectado={p.conectado} />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <IdEnDrop key={`${p.id}-${p.idDrop}`} p={p} puedeEscribir={puedeEscribir} />
                <div className="flex min-w-0 flex-col gap-1">
                  <span className={labelClassSm}>SKU de Drop</span>
                  <span className="text-sm [overflow-wrap:anywhere]">{p.skuDrop || "—"}</span>
                  <span className="text-xs text-muted-foreground">No se cambia ni en Drop ni aquí.</span>
                </div>
              </div>
            </div>
          </div>
        </Seccion>

        <Seccion icono={EstadoIcon} titulo="Estado">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="flex min-w-0 flex-col gap-1">
              <span className={labelClassSm}>En Drop</span>
              <span className="text-sm">{p.conectado ? `${ETIQUETA_ESTADO_DROP[p.estado]}` : "Ya no aparece"}</span>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <span className={labelClassSm}>Creada en Drop</span>
              <span className="text-sm">{fecha(p.creadoEnDrop)}</span>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <span className={labelClassSm}>Última lectura</span>
              <span className="text-sm">{fecha(p.ultimaVez)}</span>
            </div>
          </div>
        </Seccion>

        <Seccion icono={MargenIcon} titulo="Precio y margen">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="flex min-w-0 flex-col gap-1">
              <span className={labelClassSm}>Precio sin comisión</span>
              <span className="text-sm font-semibold tabular-nums">{p.precioProveedor === null ? "—" : <Monto valor={p.precioProveedor} moneda={moneda} />}</span>
              <span className="text-xs text-muted-foreground">{p.precioProveedor === null ? "Se lee al pulsar «Aplicar precios» en Drop" : "El nuestro: lo que se escribe en Drop"}</span>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <span className={labelClassSm}>Precio en Drop</span>
              <span className="text-sm tabular-nums">
                <Monto valor={p.precio} moneda={moneda} />
              </span>
              <span className="text-xs text-muted-foreground">Lo que paga el dropshipper, con la comisión de Drop</span>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <span className={labelClassSm}>Precio sugerido</span>
              <span className="text-sm tabular-nums">{p.precioSugerido === null ? "—" : <Monto valor={p.precioSugerido} moneda={moneda} />}</span>
            </div>
            <CostoProductoDrop p={p} moneda={moneda} puedeEscribir={puedeEscribir} />
            <div className="flex min-w-0 flex-col gap-1">
              <span className={labelClassSm}>Fulfillment</span>
              <span className="text-sm tabular-nums">{p.fulfillmentPaga === "dropshipper" ? "Lo paga el dropshipper" : p.fulfillment === null ? "—" : <Monto valor={p.fulfillment} moneda={moneda} />}</span>
              <span className="text-xs text-muted-foreground">{p.fulfillmentPaga === "dropshipper" ? "No cuenta en el margen" : p.fulfillment === null ? "Ponlo en Configuración, fila «Drop»" : "El de Drop en Configuración"}</span>
            </div>
          </div>
          <CambioPrecioPlataforma
            key={p.id}
            plataforma="drop"
            publicacionId={p.id}
            etiquetaPrecio="Precio sin comisión"
            ayudaPrecio="Drop le suma su comisión"
            precio={p.precioProveedor}
            sugerido={p.precioSugerido}
            moneda={moneda}
            esperando={p.cambioPrecio}
            puedeEscribir={puedeEscribir}
            bloqueo={
              !p.conectado
                ? "Ya no aparece en Drop: no se puede cambiar su precio."
                : p.conVariantes
                  ? "Tiene variantes en Drop: su precio se cambia allá."
                  : p.precioProveedor === null
                    ? "Para cambiar el precio desde aquí, primero pulsa «Aplicar precios» con Drop abierto: así se lee el precio sin comisión."
                    : null
            }
          />
          <dl className="grid grid-cols-2 gap-3 rounded-lg bg-muted px-4 py-3 text-sm tabular-nums">
            <div>
              <dt className="text-xs text-muted-foreground">Utilidad bruta</dt>
              <dd className="font-semibold">{p.utilidad === null ? "—" : <Monto valor={p.utilidad} moneda={moneda} />}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Margen bruto</dt>
              <dd className="flex items-center gap-1.5 font-semibold">
                {p.margen !== null && p.margen < MARGEN_BAJO && <span role="img" aria-label="Margen bajo" className="h-2 w-2 rounded-full bg-destructive" />}
                {p.margen === null ? "—" : `${Math.round(p.margen * 100)} %`}
              </dd>
            </div>
          </dl>
        </Seccion>

        {p.producto && plataformasDePais(codigoPais).length > 1 && (
          <Seccion icono={VentasIcon} titulo={`Ventas globales del país · ${nombrePais}`}>
            <VentasPlataformasProducto key={`${p.producto.id}-${codigoPais}`} id={p.producto.id} pais={codigoPais} />
          </Seccion>
        )}

        <Seccion icono={InventarioIcon} titulo="Stock">
          <AvisoEnCamino enCamino={p.enCamino} llegada={p.llegadaCamino} sinFecha={p.sinFechaCamino} sinEnvio={p.sinEnvioCamino} enCotizacion={p.enCotizacion} etapaCotizacion={p.etapaCotizacion} />
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1">
              <span className={labelClassSm}>Dónde está</span>
              <span className="text-sm">Bodega Drop</span>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <span className={labelClassSm}>Inventario en Drop</span>
              <span className={`text-sm font-semibold tabular-nums ${stockDrop(p) === 0 ? "text-destructive" : ""}`}>{p.inventario === null ? "—" : `${(stockDrop(p) ?? 0).toLocaleString("es-PA")} unidades`}</span>
              {p.inventarioExclusivo > 0 && (
                <span className="text-xs text-muted-foreground tabular-nums">
                  {Math.max(0, p.inventario ?? 0).toLocaleString("es-PA")} para todos · {p.inventarioExclusivo.toLocaleString("es-PA")} exclusivas de clientes
                </span>
              )}
              <span className="text-xs text-muted-foreground">No se edita: entra con «Gestionar inventario» (una solicitud de ingreso que la bodega aprueba).</span>
            </div>
          </div>
          {/* Quién tiene el exclusivo (4 dic 2026, pedido de Hernán): lo que Drop le guarda aparte a cada cliente. */}
          {p.exclusivos.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <span className={labelClassSm}>Exclusivo para</span>
              <ul role="list" className="m-0 flex list-none flex-col gap-1 p-0">
                {[...p.exclusivos]
                  .sort((a, b) => Number(b.activo) - Number(a.activo) || b.cantidad - a.cantidad)
                  .map((x, i) => (
                    <li key={`${x.cliente}-${x.variante ?? ""}-${i}`} className="flex flex-wrap items-baseline justify-between gap-2 rounded-md border border-border bg-card px-2.5 py-1.5 text-sm">
                      <span className="min-w-0">
                        <span className="font-medium">{x.cliente || "Cliente sin nombre"}</span>
                        {x.variante && <span className="text-muted-foreground"> · {x.variante}</span>}
                        {!x.activo && <span className="ml-1.5 rounded-full border border-border px-1.5 py-0.5 text-[11px] text-muted-foreground">inactivo</span>}
                        {x.porAgotarse && (
                          <span className="ml-1.5 rounded-full bg-destructive-soft px-1.5 py-0.5 text-[11px] font-semibold text-destructive">
                            {x.cantidad <= 0
                              ? "agotado"
                              : x.porAgotarse.dias === null
                                ? "por agotarse"
                                : `por agotarse · ~${Math.max(0, Math.floor(x.porAgotarse.dias)).toLocaleString("es-PA")} ${Math.floor(x.porAgotarse.dias) === 1 ? "día" : "días"}`}
                          </span>
                        )}
                      </span>
                      <span className="flex items-baseline gap-2">
                        {x.ventas30 !== null && (
                          <span className={`text-xs tabular-nums ${x.ventas30 <= 0 && x.activo ? "font-semibold text-destructive" : "text-muted-foreground"}`}>
                            {x.ventas30 <= 0 ? "sin ventas en 30 días" : `${x.ventas30.toLocaleString("es-PA")} ${x.ventas30 === 1 ? "venta" : "ventas"} en 30 días`}
                          </span>
                        )}
                        <span className={`tabular-nums ${x.activo ? "font-semibold" : "text-muted-foreground"}`}>{x.cantidad.toLocaleString("es-PA")} u.</span>
                      </span>
                    </li>
                  ))}
              </ul>
              {p.ventasPorCliente === null && (
                <span className="text-xs text-muted-foreground">
                  Las ventas por cliente salen con la próxima lectura de Drop (extensión «Ecomfive · Dropi» 0.8.6 o más nueva).
                  {p.verificarDropshipper ? " Sin ventas en 30 días con exclusivo activo: hay que verificar con el cliente." : ""}
                </span>
              )}
            </div>
          )}
          {/* Quiénes la venden (4 dic 2026): los clientes de Drop con ventas de esta publicación en 30 días, tengan o no exclusivo. */}
          {p.ventasPorCliente && (
            <div className="flex flex-col gap-1">
              <span className={labelClassSm}>Quiénes la vendieron · 30 días</span>
              {p.ventasPorCliente.length ? (
                <span className="text-sm">
                  {p.ventasPorCliente.map((c) => `${c.cliente} ${c.netas30.toLocaleString("es-PA")}`).join(" · ")}
                </span>
              ) : (
                <span className="text-sm text-muted-foreground">Ningún cliente la vendió en los últimos 30 días.</span>
              )}
            </div>
          )}
        </Seccion>

        {/* Quien ve «Compras» ya tiene ahí cada compra con su llegada aprox. (9 nov 2026, pedido de Alcides). */}
        {!puedeVerCompras && p.producto && p.producto.tipo !== "combo" && (
          <Seccion icono={ComprasIcon} titulo="En camino">
            <EnCaminoProducto key={`${p.producto.id}-${codigoPais}`} id={p.producto.id} pais={codigoPais} nombrePais={nombrePais} />
          </Seccion>
        )}

        {p.producto && p.producto.tipo !== "combo" && (
          <Seccion icono={InteligenciaIcon} titulo="Competencia del producto">
            <BloqueCompetencia key={`${p.producto.id}-${codigoPais}`} skuId={p.producto.id} pais={codigoPais} />
          </Seccion>
        )}

        {puedeVerCompras && p.producto && (
          <Seccion icono={ComprasIcon} titulo="Compras">
            <ComprasProducto key={p.producto.id} id={p.producto.id} />
          </Seccion>
        )}
      </div>
      <FichaProductoEmbebida productoId={productoAbierto} alCerrar={() => setProductoAbierto(null)} />
      {dialogo === "inventario" && <DialogoSolicitudInventario nombre={p.nombre} alCerrar={() => setDialogo(null)} />}
      {dialogo === "privado" && <DialogoAccesoPrivado nombre={p.nombre} disponibles={p.inventario} alCerrar={() => setDialogo(null)} />}
    </Ventana>
  );
}
