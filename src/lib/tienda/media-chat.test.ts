import assert from "node:assert/strict";
import test from "node:test";
import { armarLlamadaMedia, herramientaDeMedia } from "./media-chat";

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
