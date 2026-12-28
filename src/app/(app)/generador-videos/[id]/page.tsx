import { notFound } from "next/navigation";
import { EtiquetaMiga } from "@/components/migas/etiqueta-miga";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import { puedeVerPaisId } from "@/lib/seguridad/pais-acceso";
import { createServiceClient } from "@/lib/supabase/server";
import type { FichaProducto } from "@/lib/videos/ideas";
import { frasesDe, type EstadoVideo } from "@/lib/videos/videos";
import { cargarComun, computadoraDe, enlaces } from "../datos";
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
  const { data: p } = await supabase.from("gv_pedidos").select("id, nombre, pais_id, seleccion_id, cantidad, estado, error, ficha, hace, creado_por, creado_por_nombre").eq("id", id).maybeSingle();
  if (!p || !(await puedeVerPaisId(supabase, usuario.paisesPermitidos, p.pais_id))) notFound();
  const { data: filas } = await supabase
    .from("gv_videos")
    .select("id, orden, gancho, angulo, guion, estilo, elegido, estado, paso, error, correccion, dice, duracion_seg, video_ruta, portada_ruta, proyecto_ruta")
    .eq("pedido_id", id)
    .order("orden");
  const videos = filas ?? [];
  const local = p.hace === "computadora";
  const [computadora, urls, descargas] = await Promise.all([local ? computadoraDe(supabase, p.creado_por) : null, enlaces(supabase, videos.flatMap((v) => [v.video_ruta, v.portada_ruta])), enlaces(supabase, videos.map((v) => v.video_ruta), true)]);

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
      {!local && (
        <div className="flex justify-end">
          <GastoMes gasto={comun.gasto} />
        </div>
      )}
      <VistaPedido
        pedido={{ id: p.id, nombre: p.nombre, cantidad: p.cantidad, estado: p.estado, error: p.error, deSeleccion: !!p.seleccion_id, local, mio: !local || p.creado_por === usuario.id, dueno: p.creado_por_nombre, averiguado: (p.ficha as FichaProducto | null)?.averiguado ?? null }}
        videos={vistas}
        estilos={comun.estilos.filter((e) => e.tipo === "animacion")}
        gasto={comun.gasto}
        aviso={!local ? comun.ajustes.aviso : !computadora ? "No hay ninguna computadora conectada. Se conecta en Lo que sabe." : !computadora.vistoEn ? "Falta confirmar la computadora. Se ve en Lo que sabe." : computadora.apagada ? "Hace rato que la computadora no pregunta por videos. Enciéndela y deja Claude abierto." : null}
        puedeEscribir={!usuario.modulosSoloLectura.includes("generador-videos")}
      />
    </Pagina>
  );
}
