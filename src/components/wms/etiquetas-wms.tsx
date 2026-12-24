import { Tooltip } from "@/components/ui/tooltip";
import { StockActualizadoIcon } from "@/lib/nav-icons";
import { resumenWmsDeVariantes, textoActualizado, textoWms, textoWmsDeBodega, textoContadasDeVariantes, textoWmsDeVariantes, descuentaDesde, wmsDeProducto, type BodegaWms, type ConteoDeBodega, type WmsDeFicha, type WmsDeProducto } from "@/lib/wms/wms-activo";
import { formatearFecha } from "@/lib/formato";

// Las etiquetas «Stock actualizado» y «WMS» (24 dic 2026, pedido de Jhokser): compactas, y al pasar el cursor o enfocarlas con el teclado dicen a qué se refieren. Lo que dice cada una está en
// `src/lib/wms/wms-activo.ts` (con prueba). Van en la fila y en la ficha, en Inventario y en Producto.

const CLASE_VERDE = "bg-success-soft text-success";

/** El chulito de la caja: el producto se contó en esa bodega y su stock está al día. Con `conTexto` dice también cuándo y quién (ficha). */
export function InsigniaStockActualizado({ bodega, dia, por, conTexto = false }: { bodega: string; dia: string; por: string | null; conTexto?: boolean }) {
  const texto = textoActualizado(bodega, dia, por);
  if (!conTexto) {
    return (
      <Tooltip texto={texto}>
        <span role="img" aria-label={texto} tabIndex={0} className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded ${CLASE_VERDE}`}>
          <StockActualizadoIcon className="h-3.5 w-3.5" />
        </span>
      </Tooltip>
    );
  }
  return (
    <Tooltip texto={texto}>
      <span role="img" aria-label={texto} tabIndex={0} className={`inline-flex h-5 shrink-0 items-center gap-1 rounded px-1.5 text-[11px] font-semibold ${CLASE_VERDE}`}>
        <StockActualizadoIcon className="h-3.5 w-3.5" />
        Actualizado {formatearFecha(dia)}
        {por ? ` · ${por.split(" ")[0]}` : ""}
      </span>
    </Tooltip>
  );
}

function ChipWms({ texto, clase, etiqueta = "WMS" }: { texto: string; clase: string; etiqueta?: string }) {
  return (
    <Tooltip texto={texto}>
      <span role="img" aria-label={texto} tabIndex={0} className={`inline-flex h-5 shrink-0 items-center rounded px-1.5 text-[10px] font-bold tracking-wide ${clase}`}>
        {etiqueta}
      </span>
    </Tooltip>
  );
}

/** «WMS» de un producto: ya se contó, así que el WMS lo lleva (y, en la bodega de las tiendas, descuenta lo que salga de sus pedidos). */
export function InsigniaWms({ w }: { w: WmsDeProducto }) {
  return <ChipWms texto={textoWms(w)} clase={CLASE_VERDE} />;
}

/** «WMS» de una bodega de la ficha. */
export function InsigniaWmsDeBodega({ bodega, conteo }: { bodega: BodegaWms; conteo: ConteoDeBodega }) {
  return <ChipWms texto={textoWmsDeBodega(bodega, conteo)} clase={CLASE_VERDE} />;
}

/** Un producto con variantes: la caja con «3/24» (cuántas ya se contaron) y, si alguna ya tiene el WMS encendido, «WMS 3/24». No sale si ninguna se contó. */
export function EtiquetasWmsDeVariantes({ contadas, activas, total, bodega }: { contadas: number; activas: number; total: number; bodega: string }) {
  if (contadas === 0) return null;
  const texto = textoContadasDeVariantes({ contadas, total }, bodega);
  return (
    <>
      <Tooltip texto={texto}>
        <span role="img" aria-label={texto} tabIndex={0} className={`inline-flex h-5 shrink-0 items-center gap-1 rounded px-1.5 text-[10px] font-bold tracking-wide ${CLASE_VERDE}`}>
          <StockActualizadoIcon className="h-3.5 w-3.5" />
          {contadas}/{total}
        </span>
      </Tooltip>
      {activas > 0 && <ChipWms texto={textoWmsDeVariantes({ activas, total }, bodega)} clase={CLASE_VERDE} etiqueta={`WMS ${activas}/${total}`} />}
    </>
  );
}

/** Lo mismo, contando las variantes que ya tienen su conteo. */
export function InsigniaWmsDeVariantes({ variantes, bodega }: { variantes: readonly { wms?: WmsDeProducto | null }[]; bodega: string }) {
  return <EtiquetasWmsDeVariantes {...resumenWmsDeVariantes(variantes)} bodega={bodega} />;
}

/** Las dos etiquetas de un producto sin variantes (o de una variante) para la fila. */
export function EtiquetasWms({ wms }: { wms: WmsDeProducto | null | undefined }) {
  if (!wms) return null;
  return (
    <>
      <InsigniaStockActualizado bodega={wms.bodega} dia={wms.dia} por={wms.por} />
      {wms.activo && <InsigniaWms w={wms} />}
    </>
  );
}

/**
 * «Actualizado 24 dic · Gilexi» y «WMS» de un producto en una bodega, si ya se contó ahí; y, si el producto tiene variantes que se contaron en esa bodega, «WMS 3/24».
 * Para la ficha de Inventario (una línea por bodega) y para el bloque de inventario de la ficha de Producto.
 */
export function EtiquetasDeBodega({ datos, skuId, bodegaId, variantes = [] }: { datos: WmsDeFicha; skuId: string; bodegaId: string; variantes?: readonly string[] }) {
  const bodega = datos.bodegas.find((b) => b.bodegaId === bodegaId);
  if (!bodega) return null;
  const conteo = datos.conteos[skuId]?.find((c) => c.bodegaId === bodegaId);
  const deVariantes = variantes.map((id) => ({ wms: wmsDeProducto(datos.conteos[id], [bodega]) }));
  if (!conteo && deVariantes.every((v) => !v.wms)) return null;
  return (
    <span className="ml-2 inline-flex flex-wrap items-center gap-1.5 align-middle">
      {conteo && (
        <>
          <InsigniaStockActualizado bodega={bodega.nombre} dia={conteo.dia} por={conteo.por} conTexto />
          {descuentaDesde(conteo.dia) && <InsigniaWmsDeBodega bodega={bodega} conteo={conteo} />}
        </>
      )}
      {variantes.length > 0 && <InsigniaWmsDeVariantes variantes={deVariantes} bodega={bodega.nombre} />}
    </span>
  );
}
