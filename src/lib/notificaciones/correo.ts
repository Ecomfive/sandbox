import { credenciales } from "@/lib/espacios/credenciales";
import { exigirConexionesDelEspacio, SIN_CONEXION } from "@/lib/espacios/guardia-externa";
import { canalDeCorreo, MOTIVO_SIN_CORREO } from "./canal-correo";

const RESEND_API_URL = "https://api.resend.com/emails";

/**
 * Envía un correo por Resend (si hay `RESEND_API_KEY`) o por el SMTP de una cuenta de correo (`SMTP_USER` y `SMTP_PASS`, p. ej. Gmail con una contraseña de aplicación).
 * Si no hay ninguno configurado, no hace nada y lo dice en `motivo`: así el cron nunca falla por esto mientras se termina de configurar.
 */
export async function enviarCorreo({
  destinatarios,
  asunto,
  html,
  adjuntos,
  responderA,
}: {
  destinatarios: string[];
  asunto: string;
  html: string;
  /** Archivos adjuntos (17 dic 2026: el calendario .ics de los días festivos); `contenido` es el texto del archivo. */
  adjuntos?: { nombre: string; contenido: string }[];
  /** Adonde llegan las respuestas (`reply_to`), si no deben ir al remitente. */
  responderA?: string;
}): Promise<{ enviado: boolean; motivo?: string }> {
  const canal = canalDeCorreo(await credenciales());
  if (!canal) return { enviado: false, motivo: MOTIVO_SIN_CORREO };
  // El SMTP no pasa por el `fetch`: aquí se comprueba que la cuenta sea la de este espacio.
  if (canal.tipo === "smtp" && !(await exigirConexionesDelEspacio(canal.usuario, canal.clave).then(() => true, () => false))) return { enviado: false, motivo: SIN_CONEXION };
  if (destinatarios.length === 0) {
    return { enviado: false, motivo: "Sin destinatarios (NOTIFICACIONES_EMAIL vacío)" };
  }

  if (canal.tipo === "smtp") {
    // Se carga al usarlo: lo demás del sistema no paga por esta librería.
    const nodemailer = await import("nodemailer");
    const transporte = nodemailer.createTransport({ host: canal.host, port: canal.puerto, secure: canal.puerto === 465, auth: { user: canal.usuario, pass: canal.clave }, connectionTimeout: 15_000, socketTimeout: 30_000 });
    try {
      await transporte.sendMail({
        from: canal.desde,
        to: destinatarios,
        subject: asunto,
        html,
        ...(responderA ? { replyTo: responderA } : {}),
        ...(adjuntos?.length ? { attachments: adjuntos.map((a) => ({ filename: a.nombre, content: a.contenido, contentType: "text/calendar; charset=utf-8" })) } : {}),
      });
    } catch (e) {
      // El mensaje del servidor no lleva la contraseña; se recorta para que no salga un texto enorme en pantalla.
      throw new Error(`El correo no salió por ${canal.host}: ${(e as Error).message.slice(0, 200)}`);
    } finally {
      transporte.close();
    }
    return { enviado: true };
  }

  const respuesta = await fetch(RESEND_API_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${canal.claveApi}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: canal.desde,
      to: destinatarios,
      subject: asunto,
      html,
      ...(responderA ? { reply_to: responderA } : {}),
      ...(adjuntos?.length ? { attachments: adjuntos.map((a) => ({ filename: a.nombre, content: Buffer.from(a.contenido, "utf-8").toString("base64") })) } : {}),
    }),
  });

  if (!respuesta.ok) {
    const texto = await respuesta.text();
    throw new Error(`Resend respondió ${respuesta.status}: ${texto}`);
  }

  return { enviado: true };
}
