import { EtiquetaMiga } from "@/components/migas/etiqueta-miga";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import { esAdministrador } from "@/lib/permisos/acceso";
import { getPaisActual } from "@/lib/pais";
import { createServiceClient } from "@/lib/supabase/server";
import { loQueVende } from "@/lib/videos/aprendido-servidor";
import { cargarComun, computadoraDe } from "../datos";
import { FaltaMigracion, GastoMes } from "../piezas";
import { PanelSabe } from "./panel-sabe";

export const metadata = { title: "Lo que sabe · Generador de videos" };
export const dynamic = "force-dynamic";
/** Leer un anuncio de ejemplo puede llevar unos tres minutos. */
export const maxDuration = 300;

/** Lo que el Generador de videos ha aprendido: animaciones, reglas, anuncios de ejemplo, la voz y cuánto puede gastar. */
export default async function LoQueSabePage() {
  const usuario = await requireModulo("generador-videos");
  const supabase = createServiceClient();
  const comun = await cargarComun(supabase);
  if (!comun)
    return (
      <Pagina>
        <EncabezadoPagina titulo="Lo que sabe" oculto />
        <FaltaMigracion />
      </Pagina>
    );
  const pais = await getPaisActual(supabase);
  const [{ data: reglas }, computadora, vende] = await Promise.all([
    supabase.from("gv_reglas").select("id, texto").eq("activa", true).order("creado_en").limit(100),
    computadoraDe(supabase, usuario.id),
    pais.codigo ? loQueVende(supabase, pais.id) : null,
  ]);
  return (
    <Pagina className="flex flex-col gap-6">
      <EtiquetaMiga texto="Lo que sabe" />
      <EncabezadoPagina titulo="Lo que sabe" oculto />
      <div className="flex justify-end">
        <GastoMes gasto={comun.gasto} />
      </div>
      <PanelSabe ventas={vende && { pais: pais.nombre, al: vende.generadoEn, videos: vende.videos, vendieron: vende.vendieron, guiones: vende.guiones.length, funciona: vende.funciona, noFunciona: vende.noFunciona }} estilos={comun.estilos} reglas={(reglas ?? []) as { id: string; texto: string }[]} gasto={comun.gasto} computadora={computadora} puedeEscribir={!usuario.modulosSoloLectura.includes("generador-videos")} cambiaTopes={esAdministrador(usuario) && !usuario.modulosSoloLectura.includes("generador-videos")} />
    </Pagina>
  );
}
