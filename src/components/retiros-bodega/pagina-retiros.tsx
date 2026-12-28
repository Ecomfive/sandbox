import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { createServiceClient } from "@/lib/supabase/server";
import { ListaRetiros, type FilaRetiro } from "./lista-retiros";

/** La pantalla de «Retiros de bodega» de las dos entradas (Comunicación despacho e Inventario despacho): lee los retiros y los muestra; solo `puedeSubir` ve «Agregar». `soloDe` (despacho) limita «Editar» y «Quitar» a lo que subió esa persona. */
export async function PaginaRetiros({ puedeSubir, desdeDespacho = false, soloDe = null }: { puedeSubir: boolean; desdeDespacho?: boolean; soloDe?: string | null }) {
  const supabase = createServiceClient();
  const [{ data, error }, { data: extras }] = await Promise.all([
    supabase
    .from("despacho_retiros_bodega")
    .select("id, numero, tipo, titulo, nota, fecha, archivo_nombre, archivo_tipo, creado_por, creado_por_nombre, creado_en")
    .is("quitado_en", null)
    .order("creado_en", { ascending: false })
    .limit(1000),
    // Los archivos que se agregaron después (migración 1239): si la tabla no existe todavía, la lista sale solo con el archivo de siempre.
    supabase.from("despacho_retiros_bodega_archivos").select("id, retiro_id, nombre, tipo").is("quitado_en", null).order("creado_en", { ascending: true }).limit(5000),
  ]);
  const masArchivos = new Map<string, FilaRetiro["archivosExtra"]>();
  for (const a of (extras ?? []) as { id: string; retiro_id: string; nombre: string; tipo: string }[]) {
    masArchivos.set(a.retiro_id, [...(masArchivos.get(a.retiro_id) ?? []), { id: a.id, nombre: a.nombre, tipo: a.tipo === "pdf" ? "pdf" : "imagen" }]);
  }
  const filas: FilaRetiro[] = ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: r.id as string,
    numero: Number(r.numero),
    tipo: r.tipo as string,
    titulo: (r.titulo as string | null) ?? null,
    nota: (r.nota as string | null) ?? null,
    fecha: r.fecha ? String(r.fecha).slice(0, 10) : null,
    archivoNombre: r.archivo_nombre as string,
    archivoTipo: r.archivo_tipo === "pdf" ? "pdf" : "imagen",
    archivosExtra: masArchivos.get(r.id as string) ?? [],
    creadoPor: (r.creado_por_nombre as string | null) ?? null,
    creadoEn: r.creado_en as string,
    puedeCambiar: puedeSubir && (!soloDe || r.creado_por === soloDe),
  }));
  // De la fecha más reciente a la más antigua (la de la columna «Fecha»: la del retiro o, si no la trae, la de subida); a igual fecha, el número más alto primero. La lista deja invertirlo desde el encabezado.

  const diaDe = (f: FilaRetiro) => f.fecha ?? f.creadoEn.slice(0, 10);
  filas.sort((a, b) => diaDe(b).localeCompare(diaDe(a)) || b.numero - a.numero);
  return (
    <Pagina ancho="ancha" className="flex flex-col gap-4">
      <EncabezadoPagina titulo="Retiros de bodega" oculto>
        Las órdenes de retiro o de envío de mercancía entre inventario y despacho: ábrelas o descárgalas aquí.
      </EncabezadoPagina>
      {error ? (
        <p role="alert" className="m-0 rounded-lg border border-border bg-card px-4 py-3 text-sm text-destructive">
          Falta correr en Supabase la migración 1017 (Retiros de bodega).
        </p>
      ) : (
        <ListaRetiros filas={filas} puedeSubir={puedeSubir} desdeDespacho={desdeDespacho} />
      )}
    </Pagina>
  );
}
