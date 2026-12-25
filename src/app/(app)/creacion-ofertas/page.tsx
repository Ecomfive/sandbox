import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import { idsPaisesPermitidos } from "@/lib/seguridad/fila-pais";
import { cargarOrigenes, COLUMNAS_ORIGEN } from "@/lib/testing/origen-seleccion-datos";
import { createServiceClient } from "@/lib/supabase/server";
import { costoGuardado } from "@/lib/testing/oferta-alibaba";
import { VistaOfertas, type ProductoOferta } from "./vista-ofertas";

export const metadata = { title: "Creación de ofertas" };

export const dynamic = "force-dynamic";

// «Buscar en Alibaba» tarda hasta dos minutos y medio (la acción corre en esta página), y se repite sin la foto si la IA no la puede abrir.
export const maxDuration = 300;

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/**
 * Testing Lab › Producción: los productos de Selección en «Crear oferta» (un solo panel para todos los países), cada uno con sus
 * ofertas (de 1 a 3: nombre, unidades y precio en dólares) y el margen frente al costo del proveedor.
 */
export default async function CreacionOfertasPage() {
  const usuario = await requireModulo("creacion-ofertas");
  const supabase = createServiceClient();
  const visibles = await idsPaisesPermitidos(supabase, usuario.paisesPermitidos);
  let consulta = supabase
    .from("wms_seleccion_productos")
    .select(`id, numero, nombre, fuente, codigo_fuente, foto_url, costo_proveedor, precio_venta, url_pagina, notas, ${COLUMNAS_ORIGEN}`)
    .eq("estado", "crear_oferta")
    .order("numero", { ascending: false })
    .limit(500);
  if (visibles) consulta = consulta.in("pais_id", visibles);
  const { data: filas, error } = await consulta;
  const origenes = await cargarOrigenes(supabase, filas ?? []);
  const ids = (filas ?? []).map((f) => f.id);
  const { data: ofertas, error: errorOfertas } = ids.length
    ? await supabase.from("wms_seleccion_ofertas").select("id, seleccion_id, orden, nombre, unidades, precio, notas").in("seleccion_id", ids).order("orden")
    : { data: [], error: null };

  // Aparte, para que la pantalla cargue igual si falta la migración 1221.
  const { data: deAlibaba } = ids.length ? await supabase.from("wms_seleccion_productos").select("id, alibaba").in("id", ids) : { data: [] };
  const alibaba = new Map((deAlibaba ?? []).map((f) => [f.id as string, costoGuardado(f.alibaba)]));

  if (error || errorOfertas) {
    return (
      <Pagina ancho="media" className="flex flex-col gap-6">
        <EncabezadoPagina titulo="Creación de ofertas" oculto />
        <p role="alert" className="rounded-lg border border-border bg-card px-4 py-3 text-sm text-destructive">
          No se pudieron cargar las ofertas. Falta correr en Supabase las migraciones 0104 y 0107.
        </p>
      </Pagina>
    );
  }

  const productos: ProductoOferta[] = (filas ?? []).map((f) => ({
    id: f.id,
    numero: f.numero,
    nombre: f.nombre,
    fuente: f.fuente,
    codigoFuente: f.codigo_fuente,
    origenPais: origenes.get(f.id)?.pais ?? null,
    proveedor: origenes.get(f.id)?.proveedor ?? null,
    foto: f.foto_url,
    costo: num(f.costo_proveedor),
    precioReferencia: num(f.precio_venta),
    url: f.url_pagina,
    alibaba: alibaba.get(f.id) ?? null,
    ofertas: (ofertas ?? [])
      .filter((o) => o.seleccion_id === f.id)
      .map((o) => ({ id: o.id, orden: o.orden, nombre: o.nombre, unidades: o.unidades, precio: num(o.precio), notas: o.notas })),
  }));

  return (
    <Pagina ancho="media" className="flex flex-col gap-6">
      <EncabezadoPagina titulo="Creación de ofertas" oculto />
      <VistaOfertas productos={productos} puedeEscribir={!usuario.modulosSoloLectura.includes("creacion-ofertas")} />
    </Pagina>
  );
}
