import { notFound } from "next/navigation";
import { EtiquetaMiga } from "@/components/migas/etiqueta-miga";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import { puedeVerPaisId } from "@/lib/seguridad/pais-acceso";
import { createServiceClient } from "@/lib/supabase/server";
import { frasesDe, type EstadoVideo } from "@/lib/videos/videos";
import { cargarComun, enlaces } from "../datos";
import { FaltaMigracion, GastoMes } from "../piezas";
import { VistaPedido, type VideoVista } from "./vista-pedido";

export const metadata = { title: "Generador de videos" };
export const dynamic = "force-dynamic";
/** Pedir diez ideas puede llevar de uno a cuatro minutos si hay videos de Selección sin leer. */
export const maxDuration = 300;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Un pedido: sus ideas por aprobar y, después, sus videos. */
export default async function PedidoVideosPage({ params }: { params: Promise<{ id: string }> }) {
  const usuario = await requireModulo("generador-videos");
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const supabase = createServiceClient();
  const comun = await cargarComun(supabase);
  if (!comun)
    return (
      <Pagina>
        <EncabezadoPagina titulo="Generador de videos" oculto />
        <FaltaMigracion />
      </Pagina>
    );
  const { data: p } = await supabase.from("gv_pedidos").select("id, nombre, pais_id, seleccion_id, cantidad, estado, error").eq("id", id).maybeSingle();
  if (!p || !(await puedeVerPaisId(supabase, usuario.paisesPermitidos, p.pais_id))) notFound();
  const { data: filas } = await supabase
    .from("gv_videos")
    .select("id, orden, gancho, angulo, guion, estilo, elegido, estado, paso, error, correccion, dice, duracion_seg, video_ruta, portada_ruta, proyecto_ruta")
    .eq("pedido_id", id)
    .order("orden");
  const videos = filas ?? [];
  const [urls, descargas] = await Promise.all([enlaces(supabase, videos.flatMap((v) => [v.video_ruta, v.portada_ruta])), enlaces(supabase, videos.map((v) => v.video_ruta), true)]);

  const vistas: VideoVista[] = videos.map((v) => ({
    id: v.id,
    orden: v.orden,
    gancho: v.gancho,
    angulo: v.angulo,
    guion: Array.isArray(v.guion) ? v.guion.map(String) : [],
    estilo: v.estilo,
    elegido: v.elegido,
    estado: v.estado as EstadoVideo,
    paso: v.paso,
    error: v.error,
    correccion: v.correccion,
    dice: frasesDe(v.dice),
    segundos: v.duracion_seg === null ? null : Math.round(Number(v.duracion_seg)),
    ruta: v.video_ruta,
    video: v.video_ruta ? (urls.get(v.video_ruta) ?? null) : null,
    portada: v.portada_ruta ? (urls.get(v.portada_ruta) ?? null) : null,
    descarga: v.video_ruta ? (descargas.get(v.video_ruta) ?? null) : null,
    corregible: !!v.proyecto_ruta,
  }));

  return (
    <Pagina className="flex flex-col gap-6">
      <EtiquetaMiga texto={p.nombre} />
      <EncabezadoPagina titulo={`Videos de ${p.nombre}`} oculto />
      <div className="flex justify-end">
        <GastoMes gasto={comun.gasto} />
      </div>
      <VistaPedido
        pedido={{ id: p.id, nombre: p.nombre, cantidad: p.cantidad, estado: p.estado, error: p.error, deSeleccion: !!p.seleccion_id }}
        videos={vistas}
        estilos={comun.estilos.filter((e) => e.tipo === "animacion")}
        gasto={comun.gasto}
        aviso={comun.ajustes.aviso}
        puedeEscribir={!usuario.modulosSoloLectura.includes("generador-videos")}
      />
    </Pagina>
  );
}
