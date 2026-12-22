import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requirePestana } from "@/lib/auth";
import { sugeridoDesdeFiltro, type SugeridoCompra } from "@/lib/compras/desde-filtro";
import { filaDePaisPermitida } from "@/lib/seguridad/fila-pais";
import { createServiceClient } from "@/lib/supabase/server";
import { cargarCatalogoCompras, cargarColoresEtiquetas, cargarColoresTiendas, cargarCompras, cargarPlazosTransito } from "../datos-compras";
import type { Grupo } from "../calculos-compras";
import { TablaCompras } from "../tabla-compras";

export const metadata = { title: "Compras" };

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** «Crear compra» desde Compras › Reponer llega con `?reponer=<id del SKU>.<cantidad>`: abre la compra nueva con ese producto. */
function leerReponer(v: string | string[] | undefined): SugeridoCompra | null {
  if (typeof v !== "string") return null;
  const [skuId, n] = v.split(".");
  const cantidad = Number(n);
  return UUID.test(skuId ?? "") && Number.isInteger(cantidad) && cantidad > 0 && cantidad < 1e7 ? { skuId, cantidad } : null;
}

async function leerFiltro(v: string | string[] | undefined, permitidos: string[] | null): Promise<{ id: string; sugerido: SugeridoCompra } | null> {
  if (typeof v !== "string" || !UUID.test(v)) return null;
  const supabase = createServiceClient();
  if (!(await filaDePaisPermitida(supabase, permitidos, "wms_filtro_productos", v))) return null;
  const { data } = await supabase.from("wms_filtro_productos").select("sku_maestro_id, qty_producto, precio_unitario, tipo_envio").eq("id", v).maybeSingle();
  const sugerido = data ? sugeridoDesdeFiltro(data) : null;
  return sugerido ? { id: v, sugerido } : null;
}

const GRUPOS: Grupo[] = ["abiertas", "cotizando", "por_cotizar", "enviado_cotizacion", "cotizado", "produccion", "transito", "atrasadas", "fuera_plazo", "cerradas"];

/** Compras › Compras: el tablero (todas las columnas, agrupar, filtros de un toque) con la ficha de resumen a la derecha. */
export default async function ListaComprasPage({ searchParams }: { searchParams: Promise<{ [k: string]: string | string[] | undefined }> }) {
  const usuario = await requirePestana("compras", "lista");
  const { ver, grupo, etapa, abrir, comentario, reponer, proveedor, filtro } = await searchParams;
  // «Pasar a Compras» desde Filtro de productos llega con `?filtro=<id>`: la compra nueva abre con su producto, cantidad,
  // costo y vía de envío, y al crearla la fila de Filtro queda «Enviado a Cotización» y enlazada (se lee de la base, nunca del enlace).
  const desdeFiltro = await leerFiltro(filtro, usuario.paisesPermitidos);
  const reponerInicial = desdeFiltro?.sugerido ?? leerReponer(reponer);
  // Solo letras, números y espacios (lo pone el enlace del Portal del proveedor).
  const proveedorInicial = typeof proveedor === "string" && /^[\p{L}\p{N} .-]{1,60}$/u.test(proveedor) ? proveedor : null;
  const [{ compras, paises, vista, error, restricciones }, coloresEtiquetas, coloresTiendas, plazosTransito, catalogo] = await Promise.all([
    cargarCompras(ver),
    cargarColoresEtiquetas(),
    cargarColoresTiendas(),
    cargarPlazosTransito(),
    cargarCatalogoCompras(),
  ]);
  const grupoInicial = typeof grupo === "string" && (GRUPOS as string[]).includes(grupo) ? (grupo as Grupo) : null;
  return (
    <Pagina ancho="ancha" className="flex flex-col gap-6">
      <EncabezadoPagina titulo="Compras" oculto />
      {error ? (
        <p role="alert" className="rounded-lg border border-border bg-card px-4 py-3 text-sm text-destructive">
          No se pudieron cargar las compras.
        </p>
      ) : (
        <TablaCompras
          key={`${vista}-${grupoInicial ?? ""}-${typeof etapa === "string" ? etapa : ""}-${typeof abrir === "string" ? abrir : ""}-${typeof comentario === "string" ? comentario : ""}-${reponerInicial ? `${reponerInicial.skuId}.${reponerInicial.cantidad}` : ""}-${proveedorInicial ?? ""}-${desdeFiltro?.id ?? ""}`}
          compras={compras}
          vista={vista}
          paises={paises}
          puedeEscribir={!usuario.modulosSoloLectura.includes("compras")}
          restricciones={restricciones}
          puedeAgregarPais={usuario.modulos.includes("configuracion") && !usuario.modulosSoloLectura.includes("configuracion")}
          grupoInicial={grupoInicial}
          etapaInicial={typeof etapa === "string" ? etapa : ""}
          abrirInicial={typeof abrir === "string" ? abrir : null}
          coloresEtiquetas={coloresEtiquetas}
          coloresTiendas={coloresTiendas}
          catalogo={catalogo}
          comentarioInicial={typeof comentario === "string" ? comentario : null}
          reponerInicial={reponerInicial}
          proveedorInicial={proveedorInicial}
          filtroInicial={desdeFiltro?.id ?? null}
          plazosTransito={plazosTransito}
        />
      )}
    </Pagina>
  );
}
