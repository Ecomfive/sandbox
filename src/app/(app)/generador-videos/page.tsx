/* eslint-disable @next/next/no-img-element -- enlaces firmados de Storage */
import Link from "next/link";
import { Badge, type Tone } from "@/components/ui/badge";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import { idsPaisesPermitidos } from "@/lib/seguridad/fila-pais";
import { createServiceClient } from "@/lib/supabase/server";
import { dolares, resumenVideos, type EstadoVideo } from "@/lib/videos/videos";
import { CrearPedido, type ProductoSugerido } from "./crear-pedido";
import { cargarComun, computadoraDe, enlaces } from "./datos";
import { FaltaMigracion, GastoMes } from "./piezas";

export const metadata = { title: "Generador de videos" };
export const dynamic = "force-dynamic";
/** Leer la página de un producto y arrancar lo que quede en cola. */
export const maxDuration = 300;

const fecha = (iso: string) => {
  const dia = (d: Date) => d.toLocaleDateString("es-PA", { day: "numeric", month: "short", timeZone: "America/Panama" });
  return dia(new Date(iso)) === dia(new Date()) ? "Hoy" : dia(new Date(iso));
};

/** Testing Lab › Producción: se pide un producto, salen ideas y, con las aprobadas, Claude hace los videos (27 dic 2026, boceto aprobado). */
export default async function GeneradorVideosPage() {
  const usuario = await requireModulo("generador-videos");
  const puedeEscribir = !usuario.modulosSoloLectura.includes("generador-videos");
  const supabase = createServiceClient();
  const comun = await cargarComun(supabase);
  if (!comun)
    return (
      <Pagina>
        <EncabezadoPagina titulo="Generador de videos" oculto />
        <FaltaMigracion />
      </Pagina>
    );

  const visibles = await idsPaisesPermitidos(supabase, usuario.paisesPermitidos);
  let deProductos = supabase.from("wms_seleccion_productos").select("id, nombre, foto_url").neq("estado", "descartado").order("numero", { ascending: false }).limit(300);
  let dePedidos = supabase.from("gv_pedidos").select("id, nombre, estado, cantidad, creado_en, gv_videos(id, orden, estado, portada_ruta, estilo)").order("creado_en", { ascending: false }).limit(60);
  if (visibles) {
    deProductos = deProductos.in("pais_id", visibles);
    dePedidos = dePedidos.in("pais_id", visibles);
  }
  const [{ data: productos }, { data: pedidos }, computadora] = await Promise.all([deProductos, dePedidos, computadoraDe(supabase, usuario.id)]);
  const ids = (productos ?? []).map((p) => p.id as string);
  const videosDe = new Map<string, string>();
  for (const p of pedidos ?? []) for (const v of p.gv_videos ?? []) videosDe.set(v.id as string, p.id as string);
  const [{ data: elegidos }, { data: trabajos }, urls] = await Promise.all([
    ids.length ? supabase.from("testing_videos").select("seleccion_id").in("seleccion_id", ids).eq("elegido", true).neq("origen", "propio").not("archivo_ruta", "is", null).limit(1000) : Promise.resolve({ data: [] as { seleccion_id: string }[] }),
    videosDe.size ? supabase.from("gv_trabajos").select("video_id, costo_usd").in("video_id", [...videosDe.keys()]).limit(1000) : Promise.resolve({ data: [] as { video_id: string; costo_usd: number }[] }),
    enlaces(supabase, (pedidos ?? []).flatMap((p) => (p.gv_videos ?? []).map((v) => v.portada_ruta as string | null))),
  ]);
  const nElegidos = new Map<string, number>();
  for (const e of elegidos ?? []) nElegidos.set(e.seleccion_id, (nElegidos.get(e.seleccion_id) ?? 0) + 1);
  const gastado = new Map<string, number>();
  for (const t of trabajos ?? []) {
    const p = videosDe.get(t.video_id as string);
    if (p) gastado.set(p, (gastado.get(p) ?? 0) + Number(t.costo_usd));
  }
  const muestras = new Map(comun.estilos.map((e) => [e.clave, e.muestra]));
  const sugeridos: ProductoSugerido[] = (productos ?? []).map((p) => ({ id: p.id, nombre: p.nombre, foto: p.foto_url, videos: nElegidos.get(p.id) ?? 0 }));

  return (
    <Pagina className="flex flex-col gap-10">
      <div className="flex flex-col gap-6">
        <div className="flex justify-end">
          <EncabezadoPagina titulo="Generador de videos" oculto />
          <GastoMes gasto={comun.gasto} />
        </div>
        {puedeEscribir && <CrearPedido productos={sugeridos} estilos={comun.estilos.filter((e) => e.tipo === "animacion" && e.estado === "aprobado")} computadora={computadora} topeVideo={comun.gasto.topeVideo} />}
      </div>

      <section aria-labelledby="titulo-anteriores" className="flex flex-col gap-3">
        <h2 id="titulo-anteriores" className="text-base font-semibold">
          Videos anteriores
        </h2>
        {pedidos?.length ? (
          <ul className="flex flex-col divide-y divide-border rounded-xl border border-border bg-card">
            {pedidos.map((p) => {
              const videos = [...(p.gv_videos ?? [])].sort((a, b) => Number(b.portada_ruta !== null) - Number(a.portada_ruta !== null) || a.orden - b.orden);
              const estados = videos.map((v) => v.estado as EstadoVideo);
              const [texto, tono] = resumenPedido(p.estado, estados);
              const minis = videos.slice(0, 3).map((v) => (v.portada_ruta && urls.get(v.portada_ruta)) || muestras.get(v.estilo) || null);
              return (
                <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3">
                  <span aria-hidden="true" className="flex w-[132px] shrink-0 gap-1">
                    {minis.length ? minis.map((src, i) => (src ? <img key={i} src={src} alt="" loading="lazy" className="h-16 w-[41px] rounded-[5px] object-cover" /> : <span key={i} className="h-16 w-[41px] rounded-[5px] bg-muted" />)) : <span className="h-16 w-[41px] rounded-[5px] border border-dashed border-border-control" />}
                  </span>
                  <span className="flex min-w-48 flex-1 flex-col gap-0.5">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{p.nombre}</span>
                      <span className="[&>span]:whitespace-normal"><Badge tone={tono}>{texto}</Badge></span>
                    </span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {fecha(p.creado_en)}
                      {gastado.get(p.id) ? ` · ${dolares(gastado.get(p.id)!)} gastados` : ""}
                    </span>
                  </span>
                  <Link
                    href={`/generador-videos/${p.id}`}
                    aria-label={`Abrir ${p.nombre}`}
                    className="inline-flex min-h-11 items-center rounded-md border border-border bg-card px-4 text-sm font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground sm:min-h-9"
                  >
                    {estados.some((e) => e !== "idea") ? "Ver videos" : "Ver ideas"}
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="rounded-xl border border-border bg-card px-4 py-8 text-center text-sm text-muted-foreground">Todavía no hay videos. Elige un producto arriba para empezar.</p>
        )}
      </section>
    </Pagina>
  );
}

function resumenPedido(estado: string, videos: EstadoVideo[]): [string, Tone] {
  if (estado === "pensando") return ["Pensando ideas", "neutral"];
  if (estado === "error" && !videos.length) return ["No salieron las ideas", "destructive"];
  const hechos = videos.filter((e) => e !== "idea" && e !== "descartado");
  if (hechos.length && hechos.every((e) => e === "aprobado")) return [resumenVideos(hechos), "success"];
  return [resumenVideos(videos), hechos.some((e) => e === "listo") ? "azul" : hechos.some((e) => e === "error" || e === "detenido") ? "warning" : "neutral"];
}
