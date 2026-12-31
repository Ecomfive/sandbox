import { AvisoConexion, BarraTienda, FaltaMigracionTienda, SinTiendas } from "@/components/tienda/barra-tienda";
import Link from "next/link";
import { ProveedorSkusMaestros } from "@/components/ui/selector-sku-maestro";
import { anilloFoco } from "@/components/ui/field";
import { esAdministrador } from "@/lib/permisos/acceso";
import { cambiosRecientes, unionesAutomaticas } from "@/lib/tienda/sku-shopify-datos";
import { idsDeEnlace } from "@/lib/tienda/aviso-sku-enlace";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import { getPaisActual } from "@/lib/pais";
import { prepararContexto } from "@/lib/publicaciones/vincular";
import { createServiceClient } from "@/lib/supabase/server";
import { traerTodasLasFilas } from "@/lib/supabase/paginar";
import { cargarVariantes } from "@/lib/tienda/datos";
import { tiendasDeLaPersona } from "@/lib/tienda/acceso";
import { nombreVariante, sugerirParaVariante } from "@/lib/tienda/vincular-variante";
import { buscarPorPalabras } from "@/lib/tienda/sku-por-palabras";
import { obtenerOpcionesSkuMaestro } from "@/lib/wms/skus-maestros";
import { SkuShopify } from "./sku-shopify";
import { TraerProductos } from "./traer-productos";
import { VinculosTienda, type FilaVinculo } from "./vinculos-tienda";

export const metadata = { title: "Productos de Shopify" };

export const dynamic = "force-dynamic";
// Traer de Shopify, pasar las uniones a los pedidos y escribir SKU en Shopify tarda más de lo normal (sus acciones corren en esta página).
export const maxDuration = 300;

/**
 * Gestión de tienda › Productos de Shopify ↔ Producto (3 nov 2026): cada variante de Shopify de las tiendas del país se une a uno de nuestros productos.
 * La unión se guarda aquí y en Shopify no se cambia nada. Con nuestro SKU exacto se une sola; con un SKU distinto el sistema sugiere (nombre igual o
 * parecido, o misma foto, con las reglas de Gestión de IDs Dropi) y una persona confirma. Con eso cada pedido sabe qué producto sale de bodega.
 */
export default async function ProductosTiendaPage({ searchParams }: { searchParams: Promise<{ [k: string]: string | string[] | undefined }> }) {
  const usuario = await requireModulo("tienda-productos");
  const sp = await searchParams;
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  // Solo las tiendas de la persona (17 nov 2026: quien tiene tiendas limitadas, como la gente de Nuvo, ve solo las suyas y nunca «Todas»).
  const { tiendas, tienda, limitado, faltaMigracion } = await tiendasDeLaPersona(supabase, pais.id, sp.tienda);
  const miradas = tienda ? [tienda] : tiendas;
  const todas = await cargarVariantes(
    supabase,
    miradas.map((t) => t.id),
  );
  // Solo los productos activos en Shopify (22 dic 2026): los borradores y archivados no hace falta unirlos. Con «?inactivos=1», todos.
  // Un aviso de SKU lleva «?abrir=» con los productos que hay que mirar: salen resaltados y, si alguno no está activo, también se ven los inactivos.
  const abrir = idsDeEnlace(sp.abrir);
  const delAviso = todas.filter((v) => abrir.includes(v.id));
  const conInactivos = sp.inactivos === "1" || delAviso.some((v) => !v.activa);
  const variantes = conInactivos ? todas : todas.filter((v) => v.activa);
  const inactivas = todas.length - todas.filter((v) => v.activa).length;
  // SKU y código de barras en Shopify: con una sola tienda conectada a la vista.
  const unica = miradas.length === 1 && miradas[0].estado === "conectada" ? miradas[0] : null;
  const [automatico, historial, uniones] = unica
    ? await Promise.all([
        supabase.from("tiendas").select("actualiza_sku").eq("id", unica.id).maybeSingle().then((r) => !!r.data?.actualiza_sku),
        cambiosRecientes(supabase, unica.id),
        unionesAutomaticas(supabase, unica.id),
      ])
    : [false, null, []];
  const direccion = (inactivos: boolean) => `/tienda-tiendas/productos?${new URLSearchParams({ ...(tienda ? { tienda: tienda.id } : {}), ...(inactivos ? { inactivos: "1" } : {}) })}`;
  const puedeEscribir = !usuario.modulosSoloLectura.includes("tienda-productos");

  // Los productos nuestros (para mostrar el vinculado y elegir otro) y, solo si hay variantes sin unir, la sugerencia de cada una.
  const opciones = variantes.length ? await obtenerOpcionesSkuMaestro(supabase) : [];
  const porId = new Map(opciones.map((o) => [o.id, o]));
  const sinUnir = variantes.filter((v) => !v.skuMaestroId && !v.noFisico);
  let sugeridos = new Map<string, { skuId: string; tipo: string; metodo: string | null }>();
  if (sinUnir.length) {
    const [skus, comps] = await Promise.all([
      traerTodasLasFilas<{ id: string; codigo: string; nombre: string; tipo: string; foto_huella: string | null }>((d, h) =>
        supabase.from("skus_maestros").select("id, codigo, nombre, tipo, foto_huella").is("padre_id", null).order("id").range(d, h),
      ),
      traerTodasLasFilas<{ combo_id: string; componente_id: string; cantidad: number }>((d, h) =>
        supabase.from("sku_maestro_componentes").select("combo_id, componente_id, cantidad").order("combo_id").order("componente_id").range(d, h),
      ),
    ]);
    const ctx = prepararContexto(
      skus.map((s) => ({ id: s.id, codigo: s.codigo, nombre: s.nombre, tipo: s.tipo, huella: s.foto_huella })),
      comps.map((c) => ({ comboId: c.combo_id, componenteId: c.componente_id, cantidad: Number(c.cantidad) })),
    );
    const paraPalabras = skus.map((s) => ({ id: s.id, nombre: s.nombre, combo: s.tipo === "combo" }));
    sugeridos = new Map(
      sinUnir.flatMap((v) => {
        const s = sugerirParaVariante({ productoTitulo: v.productoTitulo, varianteTitulo: v.varianteTitulo, sku: v.sku, huella: v.huella }, ctx);
        if (s.skuId && s.tipo !== "falta_compuesto") return [[v.id, { skuId: s.skuId, tipo: s.tipo, metodo: s.metodo }] as const];
        if (s.tipo === "falta_compuesto") return [];
        // Sin sugerencia por nombre ni foto (31 dic 2026): las palabras raras y la medida. Un pack o combo no se sugiere por parecido.
        const titulo = nombreVariante(v).replace(" · ", " ");
        if (/\b(2\s*x\s*1|3\s*x\s*1|pack|combo|kit)\b|\bx\s*[2-9]\b/i.test(titulo)) return [];
        const p = buscarPorPalabras(titulo, paraPalabras);
        const id = p.probable ?? p.candidatos[0]?.id;
        return id ? [[v.id, { skuId: id, tipo: "sugerido", metodo: "parecido" }] as const] : [];
      }),
    );
  }
  const nombreTienda = new Map(tiendas.map((t) => [t.id, t.nombre]));
  // «Traer de Shopify» (12 nov 2026): para las tiendas conectadas que se miran, con la última vez que se trajeron.
  const conectadas = miradas.filter((t) => t.estado === "conectada");
  const { data: ultimaFila } = conectadas.length
    ? await supabase.from("tienda_variantes").select("actualizado_en").in("tienda_id", conectadas.map((t) => t.id)).order("actualizado_en", { ascending: false }).limit(1).maybeSingle()
    : { data: null };
  const filas: FilaVinculo[] = variantes.map((v) => {
    const s = sugeridos.get(v.id);
    const sugerido = s ? porId.get(s.skuId) : undefined;
    return {
      id: v.id,
      tienda: nombreTienda.get(v.tiendaId) ?? "",
      nombre: nombreVariante(v),
      sku: v.sku,
      foto: v.foto,
      enShopify: v.enShopify,
      noFisico: v.noFisico,
      skuMaestroId: v.skuMaestroId,
      sugerencia: sugerido && s ? { id: sugerido.id, codigo: sugerido.codigo, nombre: sugerido.nombre, exacta: s.tipo === "seguro", metodo: s.metodo } : null,
    };
  });

  return (
    <Pagina ancho="ancha" className="flex flex-col gap-5">
      <EncabezadoPagina titulo="Productos de Shopify" oculto>
        Cada variante activa de Shopify se une a uno de nuestros productos.
      </EncabezadoPagina>
      {faltaMigracion ? (
        <FaltaMigracionTienda />
      ) : !tiendas.length ? (
        <SinTiendas pais={pais.nombre} />
      ) : (
        <>
          <BarraTienda ruta="/tienda-tiendas/productos" tiendas={tiendas} tiendaId={tienda?.id ?? null} sinTodas={limitado} />
          <AvisoConexion tiendas={miradas} />
          {puedeEscribir && conectadas.length > 0 && (
            <TraerProductos tiendas={conectadas.map((t) => ({ id: t.id, nombre: t.nombre }))} ultima={(ultimaFila?.actualizado_en as string | undefined) ?? null} />
          )}
          {unica && <SkuShopify
              key={unica.id}
              tiendaId={unica.id}
              automatico={automatico}
              historial={historial}
              uniones={uniones}
              administra={puedeEscribir && esAdministrador(usuario)}
              revisarAlAbrir={sp.ver === "revisar" && delAviso.length > 0}
              resaltar={delAviso.map((v) => v.shopifyVarianteId)}
            />}
          {inactivas > 0 && (
            <Link href={direccion(!conInactivos)} className={`self-start text-sm underline underline-offset-4 ${anilloFoco}`}>
              {conInactivos ? "Ver solo los activos" : `Ver también borradores y archivados (${inactivas} variantes)`}
            </Link>
          )}
          <ProveedorSkusMaestros opciones={opciones}>
            <VinculosTienda filas={filas} varias={miradas.length > 1} puedeEscribir={puedeEscribir} resaltar={delAviso.map((v) => v.id)} desplazar={sp.ver !== "revisar"} hrefSinResaltar={direccion(conInactivos && sp.inactivos === "1")} />
          </ProveedorSkusMaestros>
        </>
      )}
    </Pagina>
  );
}
