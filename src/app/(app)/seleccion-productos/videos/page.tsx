import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import { hoyEnPanama } from "@/lib/meta-ads/sincronizar";
import { idsPaisesPermitidos } from "@/lib/seguridad/fila-pais";
import { createServiceClient } from "@/lib/supabase/server";
import { numeroSeleccion } from "../def-seleccion";
import { GuardarVideos } from "./guardar-videos";

export const metadata = { title: "Guardar videos" };

export const dynamic = "force-dynamic";
// Cada video se baja y se sube en su propia llamada; uno largo de TikTok puede tardar.
// Guardar baja cada video (hasta 100 MB) y revisarlo con IA tarda hasta un par de minutos.
export const maxDuration = 300;

/**
 * Donde llega lo que leyó el favorito «Guardar videos» en Ads Library o TikTok (banco de videos de Selección, 14 dic 2026): la
 * lectura viaja en el fragmento de la dirección (`#d=…`), que el servidor nunca ve; aquí se elige el producto de Selección y se
 * guardan los videos uno por uno.
 */
export default async function GuardarVideosPage() {
  const usuario = await requireModulo("seleccion-productos");
  const supabase = createServiceClient();
  // El panel es uno solo para todos los países.
  const visibles = await idsPaisesPermitidos(supabase, usuario.paisesPermitidos);
  let consulta = supabase.from("wms_seleccion_productos").select("id, numero, nombre").neq("estado", "descartado").order("numero", { ascending: false }).limit(1000);
  if (visibles) consulta = consulta.in("pais_id", visibles);
  const { data } = await consulta;
  const productos = (data ?? []).map((p) => ({ id: p.id as string, etiqueta: `${numeroSeleccion(p.numero as number)} ${p.nombre as string}` }));
  return (
    <Pagina ancho="angosta" className="flex flex-col gap-6">
      <EncabezadoPagina titulo="Guardar videos" />
      <GuardarVideos productos={productos} hoy={hoyEnPanama()} puedeEscribir={!usuario.modulosSoloLectura.includes("seleccion-productos")} />
    </Pagina>
  );
}
