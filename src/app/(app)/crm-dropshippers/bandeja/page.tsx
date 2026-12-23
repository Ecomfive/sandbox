import { credenciales } from "@/lib/espacios/credenciales";
import { clavesPropias360 } from "@/lib/whatsapp/webhook-360";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requirePestana } from "@/lib/auth";
import { accesoCrm, areaPropia, areasVisibles, vePresenciaEquipo } from "@/lib/crm/areas";
import { esAdministrador } from "@/lib/permisos/acceso";
import { createServiceClient } from "@/lib/supabase/server";
import { config360 } from "@/lib/whatsapp/proveedor";
import { getPaisActual } from "@/lib/pais";
import { Suspense } from "react";
import { ContenidoDireccion, EncabezadoBandejaDireccion, EsqueletoDireccion } from "../direccion/contenido-direccion";
import { VISTAS_DIRECCION, type VistaDireccion } from "../direccion/ruta";
import { TIPOS_ALERTA_CUENTA } from "@/lib/whatsapp/cuenta-bloqueada";
import { AvisoCuentaWhatsapp, type AlertaCuenta } from "./aviso-cuenta-whatsapp";
import { Bandeja } from "./bandeja";
import { cargarBandeja } from "./datos-bandeja";
import { PresenciaDireccion, type PersonaEquipo } from "./personas-en-chat";
import { permisosBandeja } from "@/lib/crm/permisos-bandeja";

export const metadata = { title: "Bandeja de WhatsApp" };

export const dynamic = "force-dynamic";
// «Analizar con IA» en la ficha del chat puede tardar en una conversación larga.
export const maxDuration = 300;

/** El equipo con su foto, para la barra de quién está trabajando. */
async function cargarEquipo(supabase: ReturnType<typeof createServiceClient>): Promise<PersonaEquipo[]> {
  const { data } = await supabase.from("perfiles").select("id, nombre, email, avatar_url").eq("activo", true);
  return (data ?? []).map((p) => ({ id: p.id as string, nombre: (p.nombre as string | null) || (p.email as string), foto: (p.avatar_url as string | null) ?? null }));
}

/** Las alertas de cuenta de WhatsApp (bloqueada, restringida…) sin marcar como vistas de los últimos 14 días; sin la migración 0170, ninguna. */
async function alertasDeCuenta(supabase: ReturnType<typeof createServiceClient>): Promise<AlertaCuenta[]> {
  const desde = new Date(Date.now() - 14 * 86_400_000).toISOString();
  const { data, error } = await supabase.from("whatsapp_alertas").select("id, titulo, detalle").in("tipo", [...TIPOS_ALERTA_CUENTA]).is("vista_en", null).gte("creado_en", desde).order("creado_en", { ascending: false }).limit(5);
  if (error) return [];
  return (data ?? []).map((a) => ({ id: a.id as string, titulo: a.titulo as string, detalle: (a.detalle as string | null) ?? null }));
}

/**
 * CRM Dropshippers › Bandeja de WhatsApp (26 oct 2026): los chats de los números de la empresa, para contestar desde el sistema.
 * **Dirección** (quien tiene «CRM: dirección (CEO)», 30 oct 2026, pedido de Hernán): su bandeja de entrada es el panel de Dirección con el diseño
 * del prototipo (Resumen, Clientes, Productos, Entregas, Equipo, Duplicados, Automatizaciones y KPIs de atención); «Chats» es esta misma bandeja de
 * WhatsApp. Un enlace para abrir un chat (`?abrir=`) va directo a Chats. Los demás ven la bandeja de siempre.
 */
export default async function BandejaWhatsappPage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const usuario = await requirePestana("crm-dropshippers", "bandeja");
  const { abrir, vista: vistaParam, dias, segmento, cliente } = await searchParams;
  const a = accesoCrm(usuario);
  const vistaDireccion: VistaDireccion | null = !a.direccion
    ? null
    : typeof abrir === "string"
      ? "chats"
      : // Las pestañas que se quitaron el 3 nov 2026 llevan a donde está ahora lo suyo: la atención va en Equipo y los duplicados en Clientes.
        (VISTAS_DIRECCION.find((v) => v.valor === vistaParam)?.valor ?? (vistaParam === "kpis" ? "equipo" : vistaParam === "duplicados" ? "clientes" : "resumen"));
  // El encabezado con las pestañas sale enseguida y el contenido llega después (`Suspense` con su `key`): al cambiar de pestaña se ve el esqueleto al
  // instante, en vez de quedar la pantalla quieta mientras carga (31 oct 2026, pedido de Hernán).
  if (vistaDireccion && vistaDireccion !== "chats") {
    const supabase = createServiceClient();
    const [pais, equipo] = await Promise.all([getPaisActual(supabase), cargarEquipo(supabase)]);
    return (
      <Pagina ancho="ancha" className="flex flex-col gap-6">
        <EncabezadoBandejaDireccion vista={vistaDireccion} pais={pais.nombre} />
        <PresenciaDireccion miId={usuario.id} espacioId={usuario.espacio?.id} equipo={equipo} />
        <Suspense key={[vistaDireccion, dias, segmento, cliente].map(String).join("|")} fallback={<EsqueletoDireccion />}>
          <ContenidoDireccion usuario={usuario} vista={vistaDireccion} dias={dias} segmento={segmento} cliente={cliente} />
        </Suspense>
      </Pagina>
    );
  }
  const supabase = createServiceClient();
  const [datos, pais, equipo, avisosCuenta] = await Promise.all([cargarBandeja(supabase, usuario), vistaDireccion ? getPaisActual(supabase) : null, cargarEquipo(supabase), alertasDeCuenta(supabase)]);
  const env = await credenciales();

  return (
    <Pagina ancho="ancha" className="flex flex-col gap-4">
      {vistaDireccion ? (
        <EncabezadoBandejaDireccion vista={vistaDireccion} pais={pais?.nombre ?? ""} />
      ) : (
        <EncabezadoPagina titulo="Bandeja de WhatsApp">Los chats de los dropshippers con los números de la empresa: se contestan desde aquí, sin el celular.</EncabezadoPagina>
      )}
      <AvisoCuentaWhatsapp alertas={avisosCuenta} puedeMarcar={a.escribeAtencion || a.escribeComercial || a.escribeDireccion} />
      {datos === null ? (
        <p role="alert" className="m-0 rounded-lg border border-warning bg-warning-soft px-4 py-3 text-sm text-warning">
          Falta correr la migración 0158 (WhatsApp) en la base.
        </p>
      ) : (
        <Bandeja
          inicial={datos}
          abrirInicial={typeof abrir === "string" ? abrir : null}
          escribe={a.escribeAtencion || a.escribeComercial || a.escribeDireccion}
          miId={usuario.id}
          espacioId={usuario.espacio?.id}
          equipo={equipo}
          direccion={a.direccion}
          verPresencia={vePresenciaEquipo(usuario)}
          verTelefono={a.verTelefonos}
          areas={areasVisibles(a)}
          miArea={areaPropia(a)}
          permisos={permisosBandeja(usuario)}
          estado360={
            // Solo para quien administra: qué datos de 360dialog tiene el servidor (si están, nunca su valor).
            esAdministrador(usuario)
              ? { clave: !!(await config360()), sandbox: !!(await config360())?.sandbox, palabraSecreta: (env.D360_WEBHOOK_CLAVE?.length ?? 0) >= 16 || clavesPropias360(env).size > 0 }
              : null
          }
        />
      )}
    </Pagina>
  );
}
