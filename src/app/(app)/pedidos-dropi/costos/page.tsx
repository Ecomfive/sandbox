import Link from "next/link";
import { SelectorEnlace } from "@/components/af4/selector-enlace";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { EstadoVacio } from "@/components/ui/estado-vacio";
import { KpiCard, KpiGrid } from "@/components/ui/kpi-card";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import { cargarContextoCostos, cargarCostosPorMes, ETIQUETA_ESTADO_COSTO, type EstadoCosto, type MesCostos, type ProductoMes } from "@/lib/dropi/costos-pedidos";
import { mesCorto, mesesEntre } from "@/lib/dropi/resumen-mensual";
import { PAIS_HOJA_COSTOS } from "@/lib/finanzas/sincronizar-costos-compras";
import { formatearFecha, formatearMoneda } from "@/lib/formato";
import { getPaisActual } from "@/lib/pais";
import { createServiceClient } from "@/lib/supabase/server";
import { obtenerOpcionesSkuMaestro } from "@/lib/wms/skus-maestros";
import { ProveedorSkusMaestros } from "@/components/ui/selector-sku-maestro";
import { TablaCostosMes, type FilaCostoMes } from "./tabla-costos-mes";

export const metadata = { title: "Costos del mes de Dropi" };

export const dynamic = "force-dynamic";

const RUTA = "/pedidos-dropi/costos";
const ESTADOS: EstadoCosto[] = ["relacionado", "por_revisar", "sin_costo"];
const mesDePanama = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Panama" }).slice(0, 7);

/** «C-9 · llegó el 20 sep 2026» (o «3 × …» si el pack usa 3 unidades). */
function textoCompra(p: ProductoMes): string {
  if (p.esEnvio) return "El valor de su línea";
  if (!p.usadas.length) return "—";
  return p.usadas
    .map((u) => `${u.cantidad > 1 ? `${u.cantidad} × ` : ""}${u.compra ? `compra ${u.compra}` : "compra"}${u.llegada ? ` · llegó el ${formatearFecha(u.llegada)}` : ""}`)
    .join("; ");
}

/**
 * Pedidos Dropi › Costos del mes (19 dic 2026, pedido de Hernán): un renglón por producto de Dropi con el producto de Producto al que
 * llega por Gestión de IDs, la compra usada, el costo por unidad, las unidades entregadas y su coste. Solo cuentan las órdenes
 * ENTREGADAS. Cada renglón dice si quedó Relacionado, Por revisar (falta o está mal el vínculo en Gestión de IDs) o Sin costo (el
 * producto no tiene compra con costo), y «Corregir» cambia el producto de esa publicación.
 */
export default async function CostosMesDropiPage({ searchParams }: { searchParams: Promise<{ [k: string]: string | string[] | undefined }> }) {
  const usuario = await requireModulo("pedidos-dropi-costos");
  const sp = await searchParams;
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);

  if (pais.codigo !== PAIS_HOJA_COSTOS) {
    return (
      <Pagina ancho="ancha">
        <EncabezadoPagina titulo="Costos del mes de Dropi" oculto />
        <EstadoVacio mensaje="Los costos de producto de Dropi solo están en Panamá (la hoja de Costos de producto es de Panamá). Cambia de país arriba para verlos." />
      </Pagina>
    );
  }

  const { data: dropi } = await supabase.from("plataformas").select("id").eq("nombre", "Dropi").maybeSingle();
  const { data: primero } = dropi ? await supabase.from("ordenes").select("fecha").eq("pais_id", pais.id).eq("plataforma_id", dropi.id).order("fecha").limit(1).maybeSingle() : { data: null };
  if (!primero) {
    return (
      <Pagina ancho="ancha">
        <EncabezadoPagina titulo="Costos del mes de Dropi" oculto />
        <EstadoVacio mensaje={`Todavía no hay pedidos de Dropi de ${pais.nombre} guardados en el sistema.`} />
      </Pagina>
    );
  }

  const enCurso = `${mesDePanama()}-01`;
  const meses = mesesEntre(`${String(primero.fecha).slice(0, 7)}-01`, enCurso);
  const pedido = typeof sp.mes === "string" ? sp.mes : "";
  // Sin elegir: el último mes cerrado (el mes en curso va a medias).
  const mes = meses.includes(pedido) ? pedido : (meses.filter((m) => m < enCurso).at(-1) ?? enCurso);
  const estadoFiltro = typeof sp.estado === "string" && (ESTADOS as string[]).includes(sp.estado) ? (sp.estado as EstadoCosto) : null;

  const [ctx, opcionesSku] = await Promise.all([cargarContextoCostos(supabase, pais.id), obtenerOpcionesSkuMaestro(supabase)]);
  const r = await cargarCostosPorMes(supabase, pais.id, mes, mes, ctx);
  if ("error" in r) {
    return (
      <Pagina ancho="ancha">
        <EncabezadoPagina titulo="Costos del mes de Dropi" oculto />
        <p role="alert" className="m-0 rounded-lg border border-border bg-card px-4 py-3 text-sm text-destructive">
          {r.error}
        </p>
      </Pagina>
    );
  }
  const datos: MesCostos = r.find((m) => m.periodo === mes) ?? { periodo: mes, productos: [], coste: 0, ordenesSinDetalle: 0, unidadesSinCosto: 0 };

  // El producto de Producto de cada renglón (N.º, SKU y nombre).
  const skuPorId = new Map(opcionesSku.map((o) => [o.id, o]));
  const filas: FilaCostoMes[] = datos.productos.map((p) => {
    const sku = p.skuId ? skuPorId.get(p.skuId) : null;
    return {
      dropiId: p.dropiId,
      nombre: p.nombre,
      estado: p.estado,
      motivo: p.motivo,
      esEnvio: p.esEnvio,
      publicacionId: p.publicacion?.id ?? null,
      publicacionNumero: p.publicacion?.numero ?? null,
      publicacionNombre: p.publicacion?.nombre ?? null,
      sku: sku ? { id: sku.id, numero: sku.numero ?? null, codigo: sku.codigo, nombre: sku.nombre } : null,
      compra: textoCompra(p),
      costoUnitario: p.costoUnitario,
      unidades: p.unidades,
      ordenes: p.ordenes,
      coste: p.coste,
    };
  });
  const cuantos = (e: EstadoCosto) => filas.filter((f) => f.estado === e).length;
  const hrefMes = (m: string, estado?: EstadoCosto | null) => `${RUTA}?${new URLSearchParams({ mes: m, ...(estado ? { estado } : {}) })}`;
  const opcionesMes = [...meses].reverse().map((m) => ({ valor: m, etiqueta: `${mesCorto(m)}${m === enCurso ? " · en curso" : ""}`, href: hrefMes(m, estadoFiltro) }));
  // Pulsar el estado que ya está elegido lo apaga.
  const hrefEstado = (e: EstadoCosto) => hrefMes(mes, estadoFiltro === e ? null : e);
  const puedeCorregir = usuario.modulos.includes("publicaciones-dropi") && !usuario.modulosSoloLectura.includes("publicaciones-dropi");

  return (
    <Pagina ancho="ancha" className="flex flex-col gap-3">
      <EncabezadoPagina titulo="Costos del mes de Dropi" oculto>
        El costo de producto de lo entregado en {pais.nombre}: cada producto de Dropi llega, por su ID en Gestión de IDs, a su producto de Producto y toma el
        costo de la última compra que llegó en el mes de la orden o antes.
      </EncabezadoPagina>

      <div className="flex flex-wrap items-center gap-2">
        <SelectorEnlace etiqueta="Elegir mes" opciones={opcionesMes} elegido={mes} />
        <span className="text-xs text-muted-foreground">
          {mes === enCurso ? "El mes en curso va a medias. " : ""}
          Solo cuentan las órdenes entregadas. Pack = N × el costo del producto; combo = la suma de sus productos; el envío prioritario cuesta el valor de su línea.
        </span>
      </div>

      <KpiGrid compacta>
        <KpiCard compacta titulo="Productos de Dropi" valor={filas.length} href={estadoFiltro ? hrefMes(mes) : undefined} activa={!estadoFiltro} ayudaLectores="Ver todos los productos del mes" />
        {ESTADOS.map((e) => (
          <KpiCard
            key={e}
            compacta
            titulo={ETIQUETA_ESTADO_COSTO[e]}
            valor={cuantos(e)}
            tono={e === "relacionado" ? "success" : e === "por_revisar" ? "warning" : "destructive"}
            href={hrefEstado(e)}
            activa={estadoFiltro === e}
            ayudaLectores={estadoFiltro === e ? `Quitar el filtro ${ETIQUETA_ESTADO_COSTO[e]}` : `Ver solo los ${ETIQUETA_ESTADO_COSTO[e].toLowerCase()}`}
          />
        ))}
        <KpiCard compacta titulo="Coste de los entregados" valor={formatearMoneda(datos.coste, pais.codigo)} />
      </KpiGrid>

      {datos.ordenesSinDetalle > 0 && (
        <p className="m-0 rounded-md border border-border bg-card px-3 py-2 text-sm">
          <span aria-hidden="true" className="mr-2 inline-block h-2 w-2 rounded-full bg-warning align-middle" />
          <strong className="font-semibold">{datos.ordenesSinDetalle.toLocaleString("es")} órdenes entregadas</strong> de este mes todavía no tienen el detalle de sus
          productos, así que su coste no está en el total. Se completan leyendo Dropi desde el 1 de septiembre: en{" "}
          <Link href="/publicaciones-dropi/actualizar" className="font-medium underline underline-offset-2">
            Actualizar Dropi
          </Link>{" "}
          pulsa «Traer historial completo» en Panamá (una sola vez).
        </p>
      )}
      {datos.unidadesSinCosto > 0 && (
        <p className="m-0 text-xs text-muted-foreground">
          {datos.unidadesSinCosto.toLocaleString("es")} unidades entregadas siguen sin costo (por revisar o sin compra): no están en el coste de arriba. Se arreglan con «Corregir».
        </p>
      )}

      {filas.length === 0 ? (
        <EstadoVacio mensaje={`No hay órdenes entregadas con productos de Dropi en ${mesCorto(mes)}.`} />
      ) : (
        <ProveedorSkusMaestros opciones={opcionesSku}>
          <TablaCostosMes filas={estadoFiltro ? filas.filter((f) => f.estado === estadoFiltro) : filas} codigoPais={pais.codigo} puedeCorregir={puedeCorregir} />
        </ProveedorSkusMaestros>
      )}
    </Pagina>
  );
}
