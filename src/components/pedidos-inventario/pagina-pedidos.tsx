import Link from "next/link";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import type { UsuarioActual } from "@/lib/auth";
import { cargarBodegasPedido, cargarComprometido, cargarPedidos, cargarStock, fichasDeProductos, fotosDeProductos, stockInventario, urlsDeCapturas } from "@/lib/pedidos-inventario/datos";
import { novedadesDe } from "@/lib/pedidos-inventario/novedades";
import { contarPorEstado, esEstado, restarComprometido } from "@/lib/pedidos-inventario/reglas";
import { createServiceClient } from "@/lib/supabase/server";
import { obtenerOpcionesSkuMaestro } from "@/lib/wms/skus-maestros";
import { NovedadesPedidos } from "./novedades";
import { LeyendaPedidos, NuevoPedido, NuevosProductos, TablaPedidos, TableroPedidos } from "./pedidos";

/**
 * Las páginas de «Solicitud de inventario», la de despacho y la de inventario (16 nov 2026, migración 0305; prototipo aprobado https://claude.ai/artifact/ReVGwYZrBG11rmKFUT7V5T):
 * los contadores por estado (filtran la tabla con `?estado=`), la tabla del Excel y la leyenda. Despacho además hace pedidos nuevos;
 * inventario ve lo que hay en la bodega de donde sale y envía.
 */
export async function PaginaPedidos({ modo, usuario, estado, archivados = false }: { modo: "despacho" | "inventario"; usuario: UsuarioActual; estado: string | undefined; archivados?: boolean }) {
  const modulo = modo === "despacho" ? "despacho-pedir-inventario" : "inventario-pedidos-despacho";
  const ruta = modo === "despacho" ? "/inventario-despacho/solicitudes" : "/inventario-pedidos-despacho";
  const rutaArchivo = modo === "despacho" ? "/inventario-despacho/archivo" : `${ruta}/archivo`;
  const puedeEscribir = !usuario.modulosSoloLectura.includes(modulo);
  const supabase = createServiceClient();
  const [{ pedidos, faltaMigracion, totalArchivados, sinArchivo, sinConfirmacion, sinEnProceso }, bodegas, comprometido] = await Promise.all([cargarPedidos(supabase, { archivados }), cargarBodegasPedido(supabase), cargarComprometido(supabase)]);
  const elegido = esEstado(estado) ? estado : null;
  const visibles = elegido ? pedidos.filter((p) => p.estado === elegido) : pedidos;
  const cuenta = contarPorEstado(pedidos);
  // Novedades (10 dic 2026): mirando también pedidos más viejos y archivados. Desde el 29 dic 2026 también las ve despacho (para corregir lo que confirmó); gestionarlas sigue siendo de inventario.
  const deNovedades = !archivados;
  const paraNovedades = deNovedades ? (await cargarPedidos(supabase, { novedades: true })).pedidos : [];
  const novedades = novedadesDe(paraNovedades);
  const verNovedades = deNovedades && estado === "novedades";

  // Despacho elige de la lista del catálogo: sin combos y sin el producto «padre» de unas variantes (se pide la variante exacta). Desde el 27 nov 2026 inventario también
  // edita los pedidos, así que también la recibe quien escribe en inventario.
  const opciones =
    puedeEscribir
      ? await obtenerOpcionesSkuMaestro(supabase).then((os) => {
          const padres = new Set(os.map((o) => o.padreId).filter(Boolean));
          return os.filter((o) => !o.compuesto && !padres.has(o.id));
        })
      : [];
  // Despacho ve cuánto hay en inventario de cada producto al elegirlo, y no puede pedir lo que no hay (19 nov 2026).
  const hayEnInventario = puedeEscribir ? await stockInventario(supabase, bodegas.origenes, undefined, comprometido) : {};
  // Comunicación despacho (20 nov 2026): al tocar el producto se abre su ficha de stock, para ver cómo está repartido. Solo con el permiso de Inventario
  // (la ficha lo pide para leer el stock).
  const skus = [...new Set([...pedidos.flatMap((p) => p.items.map((it) => it.skuId)), ...novedades.map((n) => n.skuId)].filter(Boolean))];
  const fotos = await fotosDeProductos(supabase, skus);
  // Las capturas de lo que se hizo con cada novedad (enlaces de una hora: el almacén es privado).
  const capturas = verNovedades ? await urlsDeCapturas(supabase, novedades.flatMap((n) => n.gestion?.capturas?.map((c) => c.ruta) ?? [])) : {};
  const fichas = modo === "inventario" && usuario.modulos.includes("inventario") ? await fichasDeProductos(supabase, skus) : null;
  // Inventario ve cuánto hay hoy en cada bodega de origen de los productos de sus pedidos (también los ya enviados o cerrados: la columna «Stock por bodega» ya no sale en blanco), sin lo que va en camino.
  const deLaLista = pedidos;
  const stock =
    modo === "inventario" && deLaLista.length
      ? restarComprometido(
          await cargarStock(
            supabase,
            bodegas.origenes.map((b) => b.id),
            [...new Set(deLaLista.flatMap((p) => p.items.map((it) => it.skuId)))],
          ),
          comprometido,
        )
      : {};

  return (
    <Pagina ancho="ancha" className="flex flex-col gap-4">
      <EncabezadoPagina titulo={archivados ? "Archivos de solicitudes" : "Solicitud de inventario"} oculto>
        {modo === "despacho"
          ? "Pide a inventario lo que se agotó en despacho. Te avisa en «Para ti» cuando lo prepara y cuando te entrega productos: confirma lo que llegó y recíbelo; ahí se mueve el inventario."
          : "Lo que despacho le pide a inventario: pasa cada producto a «En proceso», di de qué bodega sale y márcalo «Entregado» al llevarlo. El traslado se hace cuando despacho confirma lo que llegó."}
      </EncabezadoPagina>
      {faltaMigracion ? (
        <p role="alert" className="m-0 rounded-lg border border-border bg-card px-4 py-3 text-sm text-destructive">
          Falta correr en Supabase la migración 0305 («Solicitud de inventario»).
        </p>
      ) : (
        <>
          {modo === "despacho" && puedeEscribir && (
            <div className="flex justify-end">
              <NuevoPedido opciones={opciones} stock={hayEnInventario} bodegas={bodegas.origenes.map((b) => b.nombre)} />
            </div>
          )}
          {modo === "inventario" && puedeEscribir && !archivados && bodegas.destino && (
            <div className="flex justify-end">
              <NuevosProductos opciones={opciones} stock={hayEnInventario} origenes={bodegas.origenes} />
            </div>
          )}
          {modo === "inventario" && !bodegas.destino && (
            <p role="alert" className="m-0 rounded-lg border border-border bg-card px-4 py-3 text-sm text-destructive">
              No encontré la bodega de despacho de Panamá: hace falta una bodega propia activa cuyo nombre empiece con «Despacho».
            </p>
          )}
          {archivados ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-4 py-3 text-sm">
              <span>
                <span className="font-semibold">Archivos de solicitudes</span> · {pedidos.length.toLocaleString("es-PA")} {pedidos.length === 1 ? "solicitud" : "solicitudes"}. Ya no salen en la lista de siempre; «Sacar del archivo» las devuelve.
              </span>
              <Link href={ruta} className="font-medium text-primario underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                Volver a las solicitudes
              </Link>
            </div>
          ) : (
            <TableroPedidos modo={modo} ruta={ruta} cuenta={cuenta} total={pedidos.length} elegido={elegido} novedades={deNovedades ? novedades.filter((n) => !n.gestion).length : null} viendoNovedades={verNovedades} />
          )}
          {verNovedades ? (
            <NovedadesPedidos novedades={novedades} puedeEscribir={modo === "inventario" && puedeEscribir} puedeCorregir={modo === "despacho" && puedeEscribir} pedidos={modo === "despacho" ? Object.fromEntries(paraNovedades.filter((p) => novedades.some((n) => n.pedidoId === p.id)).map((p) => [p.id, p])) : undefined} opciones={opciones} fotos={fotos} fichas={fichas} capturas={capturas} />
          ) : (
          <TablaPedidos pedidos={archivados ? pedidos : visibles} modo={modo} puedeEscribir={puedeEscribir} origenes={bodegas.origenes} stock={stock} fichas={fichas} fotos={fotos} opciones={opciones} hayEnInventario={hayEnInventario} sinConfirmacion={sinConfirmacion} sinEnProceso={sinEnProceso} soloEnProceso={!archivados && elegido === "en_proceso"} reducida={modo === "inventario" && !archivados && (elegido === "en_proceso" || elegido === "recibido")} />
          )}
          {!archivados && !sinArchivo && (
            <p className="m-0 text-sm">
              <Link href={rutaArchivo} className="font-medium text-primario underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                Ver archivados ({totalArchivados.toLocaleString("es-PA")})
              </Link>
            </p>
          )}
          <p className="m-0 text-xs text-muted-foreground">
            Se ven todos los pedidos abiertos y los cerrados de los últimos 30 días que no estén archivados. {bodegas.destino ? `Lo enviado llega a ${bodegas.destino.nombre}.` : ""}
          </p>
          {!verNovedades && <LeyendaPedidos />}
        </>
      )}
    </Pagina>
  );
}
