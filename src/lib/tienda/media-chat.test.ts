import assert from "node:assert/strict";
import test from "node:test";
import { armarLlamadaMedia, fallaDeRespuestaMedia, herramientaDeMedia, resumenDeRespuestaMedia } from "./media-chat";

const esquema = (props: Record<string, { type: string; enum?: string[]; description?: string }>) => ({
  properties: props,
});

test("encuentra enviar_media_whatsapp en la lista de herramientas del conector", () => {
  assert.equal(
    herramientaDeMedia([
      { name: "ver_conversacion_whatsapp" },
      { name: "enviar_mensaje_whatsapp" },
      { name: "enviar_media_whatsapp" },
    ])?.name,
    "enviar_media_whatsapp",
  );
  assert.equal(herramientaDeMedia([{ name: "enviar_mensaje_whatsapp" }]), null);
});

test("arma los argumentos de media respetando nombres, enum y omitiendo caption en audio", () => {
  const h = {
    name: "enviar_media_whatsapp",
    inputSchema: esquema({
      telefono: { type: "string" },
      media_url: { type: "string" },
      tipo: { type: "string", enum: ["imagen", "video", "audio", "documento"] },
      caption: { type: "string" },
      filename: { type: "string" },
    }),
  };

  assert.deepEqual(
    armarLlamadaMedia(h, {
      telefono: "50760001111",
      url: "https://ejemplo.com/foto.png",
      tipo: "imagen",
      mime: "image/png",
      nombre: "captura.png",
      pie: "Aquí tienes la foto",
    }),
    {
      args: {
        telefono: "50760001111",
        media_url: "https://ejemplo.com/foto.png",
        tipo: "imagen",
        caption: "Aquí tienes la foto",
        filename: "captura.png",
      },
    },
  );

  // En inglés por defecto cuando no hay enum ni descripción en español.
  const enIngles = {
    name: "enviar_media_whatsapp",
    inputSchema: esquema({
      phone: { type: "string" },
      url: { type: "string" },
      media_type: { type: "string" },
      mensaje: { type: "string" },
    }),
  };
  assert.deepEqual(
    armarLlamadaMedia(enIngles, {
      telefono: "50680002222",
      url: "https://ejemplo.com/guia.pdf",
      tipo: "documento",
      mime: "application/pdf",
      nombre: "guia.pdf",
      pie: "Documento adjunto",
    }),
    {
      args: {
        phone: "50680002222",
        url: "https://ejemplo.com/guia.pdf",
        media_type: "document",
        mensaje: "Documento adjunto",
      },
    },
  );

  // Audio nunca envía caption aunque venga texto.
  assert.deepEqual(
    armarLlamadaMedia(h, {
      telefono: "50760001111",
      url: "https://ejemplo.com/nota.ogg",
      tipo: "audio",
      mime: "audio/ogg",
      nombre: "nota.ogg",
      pie: "ignorar",
    }),
    {
      args: {
        telefono: "50760001111",
        media_url: "https://ejemplo.com/nota.ogg",
        tipo: "audio",
        filename: "nota.ogg",
      },
    },
  );
});

test("un fallo de iComfly que no viene marcado como error también se avisa", () => {
  assert.equal(fallaDeRespuestaMedia({ ok: false, error: "No se pudo descargar el archivo" }), "No se pudo descargar el archivo");
  assert.equal(fallaDeRespuestaMedia({ success: false }), "iComfly no pudo enviar el archivo.");
  assert.equal(fallaDeRespuestaMedia({ status: "failed", message: "URL no accesible" }), "URL no accesible");
  assert.equal(fallaDeRespuestaMedia("Error: archivo demasiado grande"), "Error: archivo demasiado grande");
  assert.equal(fallaDeRespuestaMedia({ ok: true, message_id: "wamid.123" }), null);
  assert.equal(fallaDeRespuestaMedia({ status: "sent" }), null);
  assert.equal(fallaDeRespuestaMedia("Mensaje enviado"), null);
  assert.equal(fallaDeRespuestaMedia(null), null);
});

test("el registro de lo que contestó iComfly no lleva teléfonos", () => {
  const r = resumenDeRespuestaMedia({ ok: true, to: "50761234567", message_id: "abc", extra: { a: 1 }, lista: [1, 2] });
  assert.ok(r.includes("ok=true") && r.includes("message_id=abc") && r.includes("lista=[2]"));
  assert.ok(!r.includes("50761234567"));
});
