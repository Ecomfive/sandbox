import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { EstadoVacio } from "@/components/ui/estado-vacio";
import { Pagina } from "@/components/ui/pagina";
import { formatearEventoAuditoria } from "@/lib/auditoria-cambios";
import { requireModulo } from "@/lib/auth";
import { cargarEstadoBancos } from "@/lib/conciliacion/avisos-bancos-servidor";
import { leerBuzon } from "@/lib/conciliacion/correo-bancos-servidor";
import { MODULO_CONTROL, personasDeBancos } from "@/lib/conciliacion/personas-bancos";
import { ENTIDAD_BANCOS } from "@/lib/conciliacion/registro-bancos";
import { configGmail } from "@/lib/finanzas/facturas-gmail";
import { formatearFechaHoraCompleta } from "@/lib/formato";
import { exigirAcceso } from "@/lib/seguridad/exigir-acceso";
import { createServiceClient } from "@/lib/supabase/server";
import { ControlBancos, type EventoBanco } from "./control-bancos";

export const metadata = { title: "Control de los bancos" };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const DIAS_REGISTRO = 60;
const TIPO: Record<string, EventoBanco["tipo"]> = { abrir_bancos: "entrada", descargar_bancos: "descarga" };

export default async function ControlBancosPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const usuario = await requireModulo(MODULO_CONTROL);
  const acceso = await exigirAcceso({ modulo: MODULO_CONTROL, todaLaEmpresa: true });
  const aviso = (mensaje: string) => (
    <Pagina ancho="ancha">
      <EncabezadoPagina titulo="Control" oculto />
      <EstadoVacio mensaje={mensaje} />
    </Pagina>
  );
  if (acceso.error !== undefined) return aviso(acceso.error);
  const sp = await searchParams;
  const supabase = createServiceClient();
  const desde = new Date();
  desde.setDate(desde.getDate() - DIAS_REGISTRO);
  const buzon = await leerBuzon(supabase);
  if (buzon && "error" in buzon) return aviso(buzon.error);
  const [estado, personas, registro] = await Promise.all([
    cargarEstadoBancos(supabase),
    personasDeBancos(supabase),
    supabase.from("historial_auditoria").select("id, creado_en, usuario_nombre, accion, detalle, antes, despues").in("entidad", [ENTIDAD_BANCOS, "cob_lineas", "conc_lineas"]).gte("creado_en", desde.toISOString()).order("creado_en", { ascending: false }).limit(1000),
  ]);
  const eventos: EventoBanco[] = (registro.data ?? []).map((e) => ({
    id: String(e.id),
    cuando: formatearFechaHoraCompleta(e.creado_en as string, "PA"),
    quien: (e.usuario_nombre as string | null) ?? "Sistema",
    tipo: TIPO[e.accion as string] ?? "cambio",
    que: formatearEventoAuditoria({ accion: e.accion as string, usuario_nombre: null, detalle: e.detalle as string | null, antes: e.antes as Record<string, string> | null, despues: e.despues as Record<string, string> | null }),
  }));
  return (
    <Pagina ancho="ancha" className="flex flex-col gap-6">
      <EncabezadoPagina titulo="Control" oculto />
      <ControlBancos
        estado={estado}
        personas={personas}
        eventos={eventos}
        buzon={buzon ? { correo: buzon.correo, remitentes: buzon.remitentes, conectadoPor: buzon.conectado_por_nombre, ultimaLectura: buzon.ultima_lectura ? formatearFechaHoraCompleta(buzon.ultima_lectura, "PA") : null, error: buzon.ultimo_error } : null}
        correoDisponible={!!configGmail()}
        resultadoCorreo={typeof sp.correo === "string" ? sp.correo : null}
        puedeEscribir={!usuario.modulosSoloLectura.includes(MODULO_CONTROL)}
      />
    </Pagina>
  );
}
