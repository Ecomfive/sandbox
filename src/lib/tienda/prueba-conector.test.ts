import assert from "node:assert/strict";
import test from "node:test";
import { argumentosPara, canalesYNumeros, detalleDeParametros, codigosDe, detalleSinNumero, estadoDelNumero, etiquetasDeAsesor, mensajesRepetidos, nombresQueInteresan, parametrosConObligatorios, resumenDeLista, sinDatos } from "./prueba-conector";

const esquema = { properties: { etiqueta: { type: "string" }, limite: { type: "integer" }, pais: { type: "string" } }, required: ["etiqueta"] };

test("los argumentos salen del esquema; sin lo obligatorio no se llama", () => {
  assert.deepEqual(argumentosPara(esquema, { etiqueta: "REQUERIMIENTO HUMANO", limite: 50 }, ["limite"]), { etiqueta: "REQUERIMIENTO HUMANO", limite: 50 });
  assert.deepEqual(argumentosPara(esquema, { etiqueta: "x", limite: 50 }, []), { etiqueta: "x" });
  assert.equal(argumentosPara(esquema, { limite: 50 }, ["limite"]), null);
  assert.deepEqual(argumentosPara({ properties: { etiqueta_id: { type: "integer" }, conversation_id: { type: "integer" } } }, { etiquetaId: 7, conversacion: 4 }, ["etiquetaId"]), { etiqueta_id: 7 });
  assert.deepEqual(argumentosPara(null, {}, []), {});
  assert.deepEqual(parametrosConObligatorios(esquema), ["etiqueta*", "limite", "pais"]);
});

test("de las etiquetas solo se anotan las que hablan de un asesor", () => {
  const r = etiquetasDeAsesor({ etiquetas: [{ id: 3, nombre: "REQUERIMIENTO HUMANO", conversaciones: 7 }, { id: 4, nombre: "Cliente Inventado", conversaciones: 1 }] });
  assert.deepEqual(r, { total: 2, deAsesor: [{ id: 3, nombre: "REQUERIMIENTO HUMANO", chats: 7 }] });
  assert.deepEqual(etiquetasDeAsesor(null), { total: 0, deAsesor: [] });
});

const logs = {
  logs: [
    { conversation_id: 1, intent: "precio", action_type: "reply", message: "Hola", customer_name: "Cliente Inventado", created_at: "2026-11-29T10:00:00Z", metadata: { reason: "handoff_requested" } },
    { conversation_id: 2, intent: "Quiero hablar con alguien", action_type: "reply", phone_number: "50760000000", created_at: "2026-11-30T10:00:00Z", estado: "50760000000" },
  ],
};

test("solo códigos cortos de intención, acción, estado o motivo", () => {
  const c = codigosDe(logs);
  assert.equal(c[0], "reason=handoff_requested×1", "lo que habla de un asesor va primero");
  assert.ok(c.includes("action_type=reply×2") && c.includes("intent=precio×1"));
  for (const secreto of ["Inventado", "50760000000", "Quiero", "Hola"]) assert.ok(!c.join(" ").includes(secreto), secreto);
  assert.equal(resumenDeLista(logs), "2 elementos (2026-11-29 a 2026-11-30)");
  assert.equal(resumenDeLista({ ok: true }), "sin lista");
});

test("solo los mensajes de la tienda que se repiten en tres chats o más, sin números", () => {
  const aviso = "Te paso con un asesor. Pedido 123456";
  const chat = (id: number, extra: object = {}) => ({ conversation_id: id, contexto: [{ direction: "inbound", content: "quiero un asesor" }, { direction: "outbound", content: aviso, ...extra }] });
  const r = mensajesRepetidos({ resultados: [chat(1), chat(2), chat(3), { conversation_id: 4, direction: "outbound", content: "Hola Cliente Inventado" }] });
  assert.deepEqual(r, ["3 chats: «Te paso con un asesor. Pedido #»"]);
  assert.deepEqual(mensajesRepetidos({ resultados: [chat(1), chat(1), chat(1)] }), []);
});

test("nombres de funciones y limpieza", () => {
  assert.deepEqual(nombresQueInteresan(["ver_pedido", "get_bot_logs", "configurar_aviso_traspaso_humano"]), ["get_bot_logs", "configurar_aviso_traspaso_humano"]);
  assert.equal(sinDatos("llama al +507 6000-0000 o a ana@correo.com en https://x.test/a?b=1"), "llama al # o a (correo) en (enlace)");
});

test("canal y número: solo cuentas, y primero se abren los pendientes sin número", () => {
  assert.deepEqual(["+507 6000-0000", "•••1958", null, ""].map(estadoDelNumero), ["completo", "en parte", "sin número", "sin número"]);
  const r = canalesYNumeros(
    { conversaciones: [{ id: 1, platform: "whatsapp", phone_number: "•••1958", display_name: "Cliente Inventado" }, { id: 2, platform: "whatsapp", phone_number: null }, { id: 3, platform: "instagram" }] },
    { pendientes: [{ conversation_id: 3 }, { conversation_id: 9 }] },
  );
  assert.deepEqual(r.sinNumero, [{ id: 3, canal: "instagram" }, { id: 2, canal: "whatsapp" }]);
  assert.equal(r.lineas[1], "pendientes de respuesta (2): canal instagram, sin número: 1; no está entre las recientes: 1");
  assert.ok(!r.lineas.join(" ").includes("Inventado") && !r.lineas.join(" ").includes("1958"));
  assert.equal(detalleSinNumero([{ canal: "whatsapp", contacto: { phone_number: "+50760000000" } }]), "canal whatsapp, detalle completo: 1");
});

test("las funciones de pedidos, guías y Drop se reconocen por su nombre (y solo los nombres)", async () => {
  const { funcionesDePedidos } = await import("./prueba-conector");
  const r = funcionesDePedidos(["listar_pedidos_por_etiqueta", "ver_estado_guia_drop", "cancelar_orden", "pausar_bot_conversacion", "listar_plantillas_whatsapp", "enviar_mensaje_whatsapp"]);
  assert.deepEqual(r, ["listar_pedidos_por_etiqueta", "ver_estado_guia_drop", "cancelar_orden"]);
  assert.equal(funcionesDePedidos(Array.from({ length: 100 }, (_, i) => `pedido_${i}`)).length, 60);
});

test("funciones de actividad: solo nombres que hablan del equipo, hasta 40", async () => {
  const { funcionesDeActividad } = await import("./prueba-conector");
  const r = funcionesDeActividad(["listar_usuarios", "ver_actividad_agente", "productividad_equipo", "enviar_texto_whatsapp", "pausar_bot_conversacion", "tiempo_conectado_asesor"]);
  assert.deepEqual(r, ["listar_usuarios", "ver_actividad_agente", "productividad_equipo", "tiempo_conectado_asesor"]);
  assert.equal(funcionesDeActividad(Array.from({ length: 100 }, (_, i) => `usuario_${i}`)).length, 40);
});

test("las lecturas del equipo que «Probar» llama son de solo lectura y no piden nada", async () => {
  const { LECTURAS_DEL_EQUIPO, funcionesDeActividad } = await import("./prueba-conector");
  assert.deepEqual([...LECTURAS_DEL_EQUIPO], ["empleados_conectados", "stats_equipo", "asistencia_equipo_hoy"]);
  assert.deepEqual(funcionesDeActividad([...LECTURAS_DEL_EQUIPO]), [...LECTURAS_DEL_EQUIPO]);
  for (const n of LECTURAS_DEL_EQUIPO) assert.doesNotMatch(n, /^(marcar|registrar|incluir|configurar|crear|editar|eliminar|cambiar|actualizar|asignar)_/);
});

test("valores de estado: cuenta los estados y no deja pasar guías, teléfonos, correos ni enlaces", async () => {
  const { valoresDeEstado } = await import("./prueba-conector");
  const r = valoresDeEstado({
    pedidos: [
      { id: 1, nombre: "Ana Pérez", estado: "ENTREGADO", transportadora: "Win", guia_estado: "WIN123456", direccion: "Calle 1" },
      { id: 2, nombre: "Luis", estado: "ENTREGADO", transportadora: "Win", contacto_estado: "a@b.com" },
      { id: 3, nombre: "Eva", estado: "EN RUTA", recaudo: "No acreditado", envio: { status: "in_transit", url_status: "https://x.y/z" } },
    ],
  });
  assert.deepEqual(r.slice(0, 2), ["estado=ENTREGADO (2)", "transportadora=Win (2)"]);
  assert.ok(r.includes("estado=EN RUTA (1)"));
  assert.ok(r.includes("recaudo=No acreditado (1)"));
  assert.ok(r.includes("status=in_transit (1)"));
  assert.ok(!r.some((x) => /WIN123456|@|https|Ana|Calle/.test(x)));
});

test("nombres de lista y primer pedido", async () => {
  const { nombresDeLista, primerPedido, argumentosPara } = await import("./prueba-conector");
  assert.deepEqual(nombresDeLista({ estados: [{ id: 1, nombre: "Pendiente" }, { id: 2, name: "Entregado" }, "Cancelado"] }), ["Pendiente", "Entregado", "Cancelado"]);
  assert.equal(primerPedido({ pedidos: [{ id: "abc123", cliente: "x" }] }), "abc123");
  assert.equal(primerPedido({ pedidos: [] }), null);
  const esquema = { properties: { pedido_id: { type: "string" }, limite: { type: "number" } }, required: ["pedido_id"] };
  assert.deepEqual(argumentosPara(esquema, { pedido: "abc", limite: 5 }, []), { pedido_id: "abc" });
  assert.equal(argumentosPara(esquema, {}, []), null);
});

test("«identificador» es el pedido y «estado» se llena; el número de orden va primero", async () => {
  const { argumentosPara, primerPedido } = await import("./prueba-conector");
  const esquema = { properties: { identificador: { type: "string" }, ver_envio_effi: { type: "boolean" } }, required: ["identificador"] };
  assert.deepEqual(argumentosPara(esquema, { pedido: "CR-1001" }, []), { identificador: "CR-1001" });
  assert.deepEqual(argumentosPara({ properties: { estado: { type: "string" }, limite: { type: "number" } } }, { estado: "Entregado", limite: 3 }, ["estado", "limite"]), { estado: "Entregado", limite: 3 });
  assert.equal(primerPedido({ pedidos: [{ id: 99, order_number: "CR-1001" }] }), "CR-1001");
});

test("cruceRemitenteTipo cuenta cada remitente por tipo de mensaje, sin leer el contenido", async () => {
  const { cruceRemitenteTipo } = await import("./prueba-conector");
  const mensajes = [
    { sender_type: "admin", message_type: "text", content: "no se lee" },
    { sender_type: "admin", message_type: "text" },
    { sender_type: "bot", message_type: "template" },
    { sender_type: "customer", message_type: "text" },
    null,
    { message_type: "text" },
  ];
  assert.equal(cruceRemitenteTipo(mensajes), "admin × text ×2, bot × template ×1, customer × text ×1, ? × text ×1");
  assert.equal(cruceRemitenteTipo([]), "ninguno");
});

test("el detalle de los parámetros dice el tipo, los valores que admite y su descripción", () => {
  const esquema = { properties: { limite: { type: "integer", description: "Cuántos devolver" }, solo: { type: "string", enum: ["no_leidos", "pendientes"], description: "Filtra la lista" }, siguiente: { type: "string" } } };
  assert.equal(detalleDeParametros(esquema), "limite (integer) — Cuántos devolver; solo (string: no_leidos|pendientes) — Filtra la lista; siguiente (string)");
  assert.equal(detalleDeParametros(null), "");
  assert.equal(detalleDeParametros({ properties: "x" }), "");
});
