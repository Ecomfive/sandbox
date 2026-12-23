import { credenciales } from "@/lib/espacios/credenciales";
import { NextResponse } from "next/server";
import { esPeticionDeCron } from "@/lib/seguridad/cron";
import { createServiceClient } from "@/lib/supabase/server";
import { obtenerPendientesHoy } from "@/lib/pendientes-hoy";
import { enviarCorreo } from "@/lib/notificaciones/correo";
import { activarTareasDeLlegada, avisarTareasDeHoy } from "@/lib/crm/tareas-servidor";
import { correrSecuenciaAlta } from "@/lib/crm/secuencia-alta-servidor";
import { avisarTareasPublicacionesDeHoy } from "@/lib/publicaciones/tareas-aviso-servidor";
import { correrReglasDelDia } from "@/lib/postventa/servidor";
import { enCadaEspacio } from "@/lib/espacios/rutas-sin-persona";

const SITIO = "https://mom-beta-proveduria.vercel.app";

/** El nombre de un país lo escribe una persona (Configuración): en el correo va como texto, nunca como HTML. */
const escaparHtml = (t: string) =>
  t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

async function atenderGet(request: Request) {
  if (!esPeticionDeCron(request)) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  const destinatarios = ((await credenciales()).NOTIFICACIONES_EMAIL ?? "")
    .split(",")
    .map((e) => e.trim())
    .filter(Boolean);

  const supabase = createServiceClient();
  // Tareas del CRM (29 oct 2026): se activan las que esperaban un producto que ya llegó y a cada responsable le llega en la campana lo
  // que es para hoy. Va antes del correo y no depende de él.
  await activarTareasDeLlegada(supabase);
  // La secuencia de alta (Dirección › Automatizaciones): solo si está encendida; sus tareas vencen hoy y las avisa la línea de abajo.
  await correrSecuenciaAlta(supabase);
  await avisarTareasDeHoy(supabase);
  // Gestión de IDs Dropi (8 nov 2026): a cada persona de una tarea que vence hoy, su aviso en la campana.
  await avisarTareasPublicacionesDeHoy(supabase);
  // Cambios y reembolsos (16 nov 2026): las reglas de cada mañana de Monday (Asignado con la fecha encima o Notificar sin hacer → Estancado y aviso).
  await correrReglasDelDia(supabase).catch(() => 0);

  const { data: paises } = await supabase.from("paises").select("id, codigo, nombre").order("nombre");

  const secciones: string[] = [];
  for (const pais of paises ?? []) {
    const pendientes = await obtenerPendientesHoy(supabase, pais.id);
    const items: string[] = [];
    if (pendientes.alertasInventario > 0) {
      items.push(
        `<li>${pendientes.alertasInventario} alerta${pendientes.alertasInventario === 1 ? "" : "s"} de inventario abierta${pendientes.alertasInventario === 1 ? "" : "s"} — <a href="${SITIO}/alertas">ver</a></li>`
      );
    }
    if (pendientes.pedidosConNovedad > 0) {
      items.push(
        `<li>${pendientes.pedidosConNovedad} pedido${pendientes.pedidosConNovedad === 1 ? "" : "s"} de Dropi en Novedad — <a href="${SITIO}/pedidos-dropi">ver</a></li>`
      );
    }
    if (pendientes.saldosSinRegistrar > 0) {
      items.push(
        `<li>${pendientes.saldosSinRegistrar} plataforma${pendientes.saldosSinRegistrar === 1 ? "" : "s"} sin saldo de wallet registrado — <a href="${SITIO}/retiros">ver</a></li>`
      );
    }
    if (pendientes.retirosDropiSinVincular > 0) {
      items.push(
        `<li>${pendientes.retirosDropiSinVincular} retiro${pendientes.retirosDropiSinVincular === 1 ? "" : "s"} de Dropi sin vincular — <a href="${SITIO}/notificaciones">ver</a></li>`
      );
    }
    if (pendientes.lotesVencidos > 0) {
      items.push(
        `<li>${pendientes.lotesVencidos} lote${pendientes.lotesVencidos === 1 ? "" : "s"} vencido${pendientes.lotesVencidos === 1 ? "" : "s"} con unidades — <a href="${SITIO}/inventario/vencimientos">ver</a></li>`
      );
    }
    if (pendientes.lotesPorVencer > 0) {
      items.push(
        `<li>${pendientes.lotesPorVencer} lote${pendientes.lotesPorVencer === 1 ? "" : "s"} por vencer — <a href="${SITIO}/inventario/vencimientos">ver</a></li>`
      );
    }
    if (items.length > 0) {
      secciones.push(`<h2>${escaparHtml(pais.nombre)}</h2><ul>${items.join("")}</ul>`);
    }
  }

  if (secciones.length === 0) {
    return NextResponse.json({ enviado: false, motivo: "Sin pendientes hoy" });
  }

  const html = `<h1>Pendientes de hoy — Ecomfive</h1>${secciones.join("")}`;
  const resultado = await enviarCorreo({
    destinatarios,
    asunto: "Pendientes de hoy en Ecomfive",
    html,
  });

  return NextResponse.json(resultado);
}

export const GET = enCadaEspacio("notificaciones-diarias", atenderGet);
