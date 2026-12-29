import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireModulo } from "@/lib/auth";
import { paisesDropiDe, puedeActualizarDropi } from "@/lib/dropi-actualizar/partes";
import { createServiceClient } from "@/lib/supabase/server";
import { vigiladoDe } from "@/lib/competencia/analisis";
import { perfilProveedor } from "@/lib/scraping/perfil-proveedor";
import { cargarPanel } from "../../publicaciones-dropi/actualizar/datos";
import { cargarScraping } from "../datos-scraping";
import { ActualizarReferentes } from "./actualizar-referentes";
import { DescubrirProveedores, type LecturaDescubrir, type ProveedorDescubiertoVista } from "./descubrir";
import { VistaProveedores, type ResumenProveedor } from "./vista-proveedores";

export const metadata = { title: "Proveedores referentes" };

export const dynamic = "force-dynamic";
// Leer y guardar el catálogo de un país (acciones de esta página: «Actualizar ahora» y «Descubrir proveedores») puede tardar unos minutos.
export const maxDuration = 300;

/** La última lectura del catálogo de México (migración 0157) y sus proveedores, de más a menos interesantes. Sin la migración, nada. */
async function cargarDescubrir(supabase: SupabaseClient, seguidos: Set<number>): Promise<{ lectura: LecturaDescubrir | null; proveedores: ProveedorDescubiertoVista[] }> {
  const { data: l, error } = await supabase.from("scraping_descubrir_lecturas").select("id, estado, productos, proveedores, con_anterior, error, inicio, fin").eq("pais", "mx").order("inicio", { ascending: false }).limit(1).maybeSingle();
  if (error || !l) return { lectura: null, proveedores: [] };
  const lectura: LecturaDescubrir = { estado: l.estado, productos: l.productos, proveedores: l.proveedores, conAnterior: l.con_anterior, error: l.error, inicio: l.inicio, fin: l.fin };
  // Los proveedores salen de la última lectura terminada (la de ahora puede estar corriendo o haber fallado).
  const { data: lista } = await supabase.from("scraping_descubrir_lecturas").select("id").eq("pais", "mx").eq("estado", "lista").order("inicio", { ascending: false }).limit(1).maybeSingle();
  if (!lista) return { lectura, proveedores: [] };
  const { data } = await supabase
    .from("scraping_descubrir_proveedores")
    .select("dropi_proveedor_id, nombre, productos, nuevos_30, stock, ventas_estimadas, con_ventas, destacados")
    .eq("lectura_id", lista.id)
    .order("ventas_estimadas", { ascending: false, nullsFirst: false })
    .order("nuevos_30", { ascending: false })
    .order("productos", { ascending: false })
    .limit(1000);
  return {
    lectura,
    proveedores: (data ?? []).map((p) => ({
      dropiId: Number(p.dropi_proveedor_id),
      nombre: p.nombre as string,
      productos: p.productos as number,
      nuevos30: p.nuevos_30 as number,
      stock: Number(p.stock),
      ventas: p.ventas_estimadas === null ? null : Number(p.ventas_estimadas),
      conVentas: p.con_ventas as number,
      destacados: (p.destacados as ProveedorDescubiertoVista["destacados"]) ?? [],
      seguido: seguidos.has(Number(p.dropi_proveedor_id)),
    })),
  };
}

/** Scraping de proveedores › Proveedores: los referentes que se siguen cada día, de cualquier país, con sus cifras. */
export default async function Page() {
  const usuario = await requireModulo("scraping-proveedores");
  const puedeEscribir = !usuario.modulosSoloLectura.includes("scraping-proveedores");
  const supabase = createServiceClient();
  const datos = await cargarScraping(supabase);
  if (!datos) {
    return (
      <Pagina ancho="ancha" className="flex flex-col gap-6">
        <EncabezadoPagina titulo="Proveedores referentes" oculto />
        <p className="rounded-[10px] border border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground">Falta correr la migración 0105 (Scraping de proveedores) en Supabase.</p>
      </Pagina>
    );
  }
  // El logo y la categoría de cada uno (migración 0225; sin ella, sin logos: la página dibuja las iniciales).
  const { data: extra } = await supabase.from("scraping_proveedores").select("id, logo_url, categoria").eq("activo", true);
  const extraPorId = new Map((extra ?? []).map((x) => [x.id as string, x as { logo_url: string | null; categoria: string | null }]));
  const resumen: ResumenProveedor[] = datos.proveedores.map((p) => {
    const suyos = datos.filas.filter((f) => f.proveedorId === p.id);
    const regs = datos.registros.filter((r) => r.proveedorId === p.id);
    return {
      ...p,
      productos: suyos.filter((f) => f.estado !== "desaparecido").length,
      nuevos: suyos.filter((f) => f.nuevo).length,
      ventas30: suyos.reduce((a, f) => a + f.ventas30, 0),
      paraTestear: suyos.filter((f) => f.recomendacion === "testear").length,
      registros: regs.slice(-30).reverse(),
      busqueda: datos.busquedas.find((b) => b.proveedorId === p.id) ?? null,
      logo: extraPorId.get(p.id)?.logo_url ?? null,
      verificado: extraPorId.get(p.id)?.categoria === "VERIFICADO",
      vigilado: p.dropiId ? vigiladoDe(p.pais, p.dropiId) : null,
      // La ficha completa: categorías fuertes, lo que tiene y nosotros no, lo que más vende, lo nuevo (3 nov 2026).
      perfil: perfilProveedor(suyos),
    };
  });
  // Los más top primero: por las órdenes que muestra Dropi (las últimas cifras anotadas; 3 nov 2026, pedido de Hernán).
  resumen.sort((a, b) => (b.registros[0]?.ordenes ?? -1) - (a.registros[0]?.ordenes ?? -1));
  // «Actualizar ahora»: la lectura de Competencia del país, para quien actualiza Dropi (como en «Datos») y solo los países de los proveedores de la lista.
  const actualizables = puedeActualizarDropi(usuario) ? paisesDropiDe(usuario.paisesPermitidos).filter((c) => resumen.some((p) => p.pais === c)) : [];
  const panel = actualizables.length ? await cargarPanel(supabase, usuario.id, actualizables) : null;
  return (
    <Pagina ancho="ancha" className="flex flex-col gap-6">
      <EncabezadoPagina titulo="Proveedores referentes" oculto />
      <VistaProveedores proveedores={resumen} puedeEscribir={puedeEscribir} actualizar={panel && <ActualizarReferentes paises={actualizables} panel={panel} />} />
      <DescubrirProveedores
        {...(await cargarDescubrir(supabase, new Set(datos.proveedores.filter((p) => p.pais === "mx" && p.dropiId).map((p) => Number(p.dropiId)))))}
        puedeLeer={puedeEscribir && puedeActualizarDropi(usuario)}
        puedeSeguir={puedeEscribir}
      />
    </Pagina>
  );
}
