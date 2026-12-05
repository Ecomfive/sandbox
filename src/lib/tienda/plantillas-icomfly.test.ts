import assert from "node:assert/strict";
import test from "node:test";
import {
  armarLlamadaCrearPlantilla,
  armarLlamadaEnviarAprobacion,
  extraerErrorHerramienta,
  extraerIdPlantilla,
  normalizarListaPlantillasEstado,
  validarDatosPlantilla,
} from "./plantillas-icomfly";

const esquema = (props: Record<string, { type: string; enum?: string[] }>) => ({
  properties: props,
});

test("valida nombre en minúsculas y guiones bajos y límites de Meta", () => {
  assert.match(
    validarDatosPlantilla({
      nombre: "Nombre Con Mayúsculas",
      categoria: "UTILITY",
      idioma: "es",
      encabezadoTipo: "ninguno",
      cuerpo: "Hola",
    }) ?? "",
    /minúsculas/,
  );

  assert.equal(
    validarDatosPlantilla({
      nombre: "confirmacion_pedido_1",
      categoria: "UTILITY",
      idioma: "es",
      encabezadoTipo: "texto",
      encabezadoTexto: "Actualización",
      cuerpo: "Hola {{1}}, tu pedido está listo.",
      pie: "Equipo Kenku",
      botones: [{ tipo: "quick_reply", texto: "Confirmar" }],
    }),
    null,
  );
});

test("arma llamada a crear_borrador_plantilla_whatsapp según su inputSchema", () => {
  const h = {
    name: "crear_borrador_plantilla_whatsapp",
    inputSchema: esquema({
      nombre: { type: "string" },
      categoria: { type: "string", enum: ["UTILITY", "MARKETING", "AUTHENTICATION"] },
      idioma: { type: "string" },
      tipo_encabezado: { type: "string", enum: ["none", "text", "image", "video", "document"] },
      texto_encabezado: { type: "string" },
      cuerpo: { type: "string" },
      pie: { type: "string" },
    }),
  };

  assert.deepEqual(
    armarLlamadaCrearPlantilla(h, {
      nombre: "seguimiento_hoy",
      categoria: "UTILITY",
      idioma: "es",
      encabezadoTipo: "texto",
      encabezadoTexto: "Tu pedido",
      cuerpo: "Hola {{1}}, ¿confirmas?",
      pie: "Kenku",
    }),
    {
      args: {
        nombre: "seguimiento_hoy",
        categoria: "UTILITY",
        idioma: "es",
        tipo_encabezado: "text",
        texto_encabezado: "Tu pedido",
        cuerpo: "Hola {{1}}, ¿confirmas?",
        pie: "Kenku",
      },
    },
  );
});

test("arma llamada al esquema real de iComfly (header_tipo, header_texto, botones en español)", () => {
  const h = {
    name: "crear_borrador_plantilla_whatsapp",
    inputSchema: esquema({
      nombre: { type: "string" },
      categoria: { type: "string", enum: ["UTILITY", "MARKETING", "AUTHENTICATION"] },
      idioma: { type: "string" },
      header_tipo: { type: "string", enum: ["none", "text", "image", "video", "document", "location"] },
      header_texto: { type: "string" },
      cuerpo: { type: "string" },
      variables_ejemplo: { type: "array" },
      pie: { type: "string" },
      botones: { type: "array" },
    }),
  };

  assert.deepEqual(
    armarLlamadaCrearPlantilla(h, {
      nombre: "aviso_envio",
      categoria: "UTILITY",
      idioma: "es",
      encabezadoTipo: "texto",
      encabezadoTexto: "Envío",
      cuerpo: "Hola {{1}}, tu pedido salió.",
      pie: "Oferfy",
      botones: [{ tipo: "quick_reply", texto: "Gracias" }],
    }),
    {
      args: {
        nombre: "aviso_envio",
        categoria: "UTILITY",
        idioma: "es",
        header_tipo: "text",
        header_texto: "Envío",
        cuerpo: "Hola {{1}}, tu pedido salió.",
        variables_ejemplo: ["ejemplo_1"],
        pie: "Oferfy",
        botones: [{ tipo: "QUICK_REPLY", texto: "Gracias" }],
      },
    },
  );
});

test("arma llamada a enviar_plantilla_a_aprobacion con id o nombre", () => {
  const h = {
    name: "enviar_plantilla_a_aprobacion",
    inputSchema: esquema({ borrador_id: { type: "number" }, idioma: { type: "string" } }),
  };
  assert.deepEqual(armarLlamadaEnviarAprobacion(h, { id: "42", nombre: "seguimiento_hoy", idioma: "es" }), {
    args: { borrador_id: 42, idioma: "es" },
  });
});

test("normaliza borradores y estados devueltos por iComfly", () => {
  const lista = normalizarListaPlantillasEstado({
    borradores: [
      { id: 10, name: "promo_dic", language: "es", category: "MARKETING", status: "rejected", rejected_reason: "Formato inválido", body: "Hola" },
    ],
  });
  assert.equal(lista.length, 1);
  assert.equal(lista[0].estado, "REJECTED");
  assert.equal(lista[0].motivoRechazo, "Formato inválido");

  const desdeData = normalizarListaPlantillasEstado({
    data: [{ draft_id: "99", nombre: "prueba_cr", idioma: "es", categoria: "UTILITY", estado: "DRAFT" }],
  });
  assert.equal(desdeData[0].id, "99");
  assert.equal(desdeData[0].nombre, "prueba_cr");
});

test("extrae errores ocultos e IDs anidados en respuestas de iComfly", () => {
  assert.equal(extraerErrorHerramienta({ ok: false, error: "Falta ejemplo de variable" }), "Falta ejemplo de variable");
  assert.equal(extraerErrorHerramienta({ ok: true, draft_id: 77 }), null);
  assert.equal(extraerIdPlantilla({ data: { borrador_id: 88 } }), "88");
  assert.equal(extraerIdPlantilla({ borrador: { id: "abc-1" } }), "abc-1");
});
