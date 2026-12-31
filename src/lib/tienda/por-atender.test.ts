import assert from "node:assert/strict";
import test from "node:test";
import { paginaDe, quienEscribio, colaDeConversacion, conNoLeidos, esCortesia, soloCortesiaDesde, pedidoCitado, pedidosDeCadaChat, ordenarPorEspera, recientesDe, sinContestar, yaAtendido, deOtroCanal, sinOtrosCanales, sinResponderDe, telefonoCompleto, textoEspera, ultimoDeConversacion, unirEnEspera, urgenciaDeEspera } from "./por-atender";

const sinResponder = {
  total: 3,
  pendientes: [
    { conversation_id: 1, display_name: "Ana", ultimo_mensaje: "¿Llega hoy?", minutos_sin_respuesta: 12, last_message_at: "2026-11-30T20:00:00Z" },
    { conversation_id: 2, display_name: "Luis", ultimo_mensaje: "Quiero\n\nuna garantía", minutos_sin_respuesta: 3000, last_message_at: {} },
  ],
  respuestas_que_no_llegaron: [
    { conversation_id: 1, display_name: "Ana", ultimo_mensaje: "otra", minutos_sin_respuesta: 12, motivo_del_fallo: "número bloqueado" },
    { conversation_id: 3, display_name: "Eva", minutos_sin_respuesta: 90 },
  ],
};

test("sin responder: el que más espera primero y una fila por chat", () => {
  const r = sinResponderDe(sinResponder);
  assert.deepEqual(r.chats.map((c) => c.conversacion), [2, 3, 1]);
  assert.equal(r.total, 3);
  assert.equal(r.chats[0].ultimo, "Quiero una garantía");
  assert.equal(r.chats[0].desde, null, "una fecha que no es texto no se usa");
  assert.equal(r.chats[2].noLlego, "número bloqueado");
  assert.equal(r.chats[2].ultimo, "¿Llega hoy?");
  assert.equal(r.chats[1].noLlego, "WhatsApp rechazó la respuesta.");
  assert.deepEqual(sinResponderDe(null), { total: 0, entregados: 0, chats: [] });
});

test("de un chat con el bot apagado: espera solo si el último mensaje es del cliente", () => {
  const ahora = Date.parse("2026-11-30T21:00:00Z");
  const conv = (direction: string) => ({ contacto: { display_name: "Ana" }, mensajes: [{ id: 8, direction: "outbound", content: "hola", created_at: "2026-11-30T10:00:00Z" }, { id: 9, direction, content: "¿sigue?", created_at: "2026-11-30T19:00:00Z" }] });
  assert.deepEqual(ultimoDeConversacion(conv("inbound"), ahora), { nombre: "Ana", ultimo: "¿sigue?", minutos: 120, desde: "2026-11-30T19:00:00Z" });
  assert.equal(ultimoDeConversacion(conv("outbound"), ahora).minutos, null);
  assert.deepEqual(ultimoDeConversacion({}, ahora), { nombre: "", ultimo: "", minutos: null, desde: null });
});

test("los que no esperan van al final", () => {
  const o = ordenarPorEspera([{ minutos: null, apagadoEn: "2026-11-01" }, { minutos: 5, apagadoEn: null }, { minutos: null, apagadoEn: "2026-11-20" }, { minutos: 500, apagadoEn: null }]);
  assert.deepEqual(o.map((x) => x.minutos ?? x.apagadoEn), [500, 5, "2026-11-20", "2026-11-01"]);
});

test("un teléfono oculto no sirve para escribir", () => {
  assert.equal(telefonoCompleto("•••••••1958", "PA"), null);
  assert.equal(telefonoCompleto("***1958", "PA"), null);
  assert.equal(telefonoCompleto("1958", "PA"), null);
  assert.equal(telefonoCompleto("+507 6000-0000", "PA"), "50760000000");
  assert.equal(telefonoCompleto(null, "PA"), null);
});

test("la espera en palabras y cuánto aprieta", () => {
  assert.deepEqual([12, 300, 1440, 4500].map(textoEspera), ["12 min", "5 h", "1 d", "3 d 3 h"]);
  assert.deepEqual([null, 59, 60, 1440].map(urgenciaDeEspera), ["normal", "normal", "atencion", "urgente"]);
});

test("sin responder suma los chats con el bot apagado que esperan, sin repetir ni sumar los que ya respondieron", () => {
  const c = (conversacion: number, minutos: number | null, tiendaId = "t1") => ({ tiendaId, conversacion, minutos });
  const r = unirEnEspera([c(1, 30), c(2, 600)], [c(2, 600), c(3, 90), c(4, null), c(1, 30, "t2")]);
  assert.deepEqual(r.map((x) => `${x.tiendaId}:${x.conversacion}`), ["t1:2", "t1:3", "t1:1", "t2:1"]);
  assert.deepEqual(unirEnEspera([], [c(9, null)]), []);
});

test("chats recientes: espera si el cliente escribió de último; uno sin abrir que el bot contestó no", () => {
  const ahora = Date.parse("2026-12-03T15:00:00Z");
  const r = recientesDe(
    {
      conversaciones: [
        { id: 1, display_name: "Ana", phone_number: "•••1958", last_message_at: "2026-12-03T14:00:00Z", last_message_text: "¿Llega hoy?", last_message_sender: "contact", unread_count: 2, pendiente_respuesta: false, platform: "whatsapp" },
        { id: 2, display_name: "Luis", last_message_sender: "bot", unread_count: 4, pendiente_respuesta: false },
        { id: 3, display_name: "Eva", last_message_sender: null, unread_count: 0, pendiente_respuesta: true },
        { id: 4, display_name: "Otro", platform: "instagram", pendiente_respuesta: true },
      ],
    },
    ahora,
  );
  assert.deepEqual([...r.keys()], [1, 2, 3]);
  assert.deepEqual([r.get(1)!.espera, r.get(1)!.minutos, r.get(1)!.sinLeer, r.get(1)!.cola], [true, 60, 2, "1958"]);
  assert.equal(r.get(2)!.espera, false);
  assert.equal(r.get(3)!.espera, true);
});

test("cuántos mensajes del cliente quedaron al final sin respuesta; una nota no cuenta como respuesta", () => {
  const m = (id: number, direction: string, message_type = "text") => ({ id, direction, message_type, sender_type: direction === "inbound" ? "contact" : "bot", content: "x" });
  assert.equal(sinContestar({ mensajes: [m(1, "inbound"), m(2, "outbound"), m(3, "inbound"), m(4, "outbound", "note"), m(5, "inbound")] }), 2);
  assert.equal(sinContestar({ mensajes: [m(1, "inbound"), m(2, "outbound")] }), 0);
  assert.equal(sinContestar(null), 0);
});

test("marcado como leído: sale hasta que el cliente vuelva a escribir", () => {
  const ahora = Date.parse("2026-12-03T15:00:00Z");
  const marca = "2026-12-03T14:30:00Z";
  assert.equal(yaAtendido({ desde: "2026-12-03T14:00:00Z", minutos: 60 }, 0, marca, ahora), true);
  assert.equal(yaAtendido({ desde: "2026-12-03T14:45:00Z", minutos: 15 }, 1, marca, ahora), false);
  assert.equal(yaAtendido({ desde: null, minutos: 60 }, 0, marca, ahora), true);
  assert.equal(yaAtendido({ desde: null, minutos: 10 }, 0, marca, ahora), false);
  assert.equal(yaAtendido({ desde: null, minutos: null }, 2, marca, ahora), false);
  assert.equal(yaAtendido({ desde: null, minutos: null }, 0, marca, ahora), true);
  assert.equal(yaAtendido({ desde: "2026-12-03T14:00:00Z", minutos: 60 }, 0, null, ahora), false);
});

test("cortesía: solo lo que cierra la conversación", () => {
  for (const t of ["Gracias", "Okey gracias", "Muchas gracias!", "ok", "Listo, gracias 🙏", "Dios le bendiga", "Perfecto gracias", "👍", "Buenas tardes, gracias", "Gracia"]) assert.equal(esCortesia(t), true, t);
  for (const t of ["Gracias, y cuándo llega?", "Gracia ya llego", "Para saber", "Barriada billa isabella segunda etapa casa 4", "Sí", "No me ha llegado", "", null]) assert.equal(esCortesia(t), false, String(t));
});

test("después de la marca se miran todos los mensajes del cliente, no solo el último", () => {
  const m = (id: number, de: "cliente" | "equipo", texto: string, vistoEn: string | null = null) => ({ id, conversacionId: 1, de, tipo: "text", texto, estado: null, mediaUrl: null, mediaTipo: null, transcripcion: null, vistoEn, autor: null }) as Parameters<typeof soloCortesiaDesde>[0][number];
  const antes = [m(1, "cliente", "Hola, ¿cuándo llega mi pedido?"), m(2, "equipo", "Mañana")];
  // Con el id del último mensaje visto: solo cuentan los que llegaron después.
  assert.equal(soloCortesiaDesde([...antes, m(3, "cliente", "Okey gracias")], { en: "2026-12-03T14:30:00Z", mensaje: 2 }), true);
  assert.equal(soloCortesiaDesde([...antes, m(3, "cliente", "No me ha llegado nada"), m(4, "cliente", "Gracias")], { en: "2026-12-03T14:30:00Z", mensaje: 2 }), false);
  assert.equal(soloCortesiaDesde([...antes, m(3, "cliente", "Gracias"), m(4, "cliente", "")], { en: "2026-12-03T14:30:00Z", mensaje: 2 }), false);
  // Sin id, por la hora de cada mensaje.
  const h = (min: number) => `2026-12-03T14:${String(min).padStart(2, "0")}:00Z`;
  assert.equal(soloCortesiaDesde([m(1, "cliente", "¿Me ayudan?", h(10)), m(2, "equipo", "Claro", h(20)), m(3, "cliente", "Gracias", h(40)), m(4, "cliente", "Listo", h(41))], { en: h(30), mensaje: null }), true);
  assert.equal(soloCortesiaDesde([m(1, "cliente", "Gracias", h(40)), m(2, "cliente", "¿Y mi guía?", h(41))], { en: h(30), mensaje: null }), false);
  // Sin id ni horas: los que esperan al final del chat.
  assert.equal(soloCortesiaDesde([m(1, "cliente", "¿Cuándo llega?"), m(2, "equipo", "Mañana"), m(3, "cliente", "Gracias")], { en: "2026-12-03T14:30:00Z", mensaje: null }), true);
  assert.equal(soloCortesiaDesde([m(1, "equipo", "Mañana")], { en: null, mensaje: null }), false);
});

test("un recordatorio del bot que no llegó no vuelve a poner en la lista un chat ya marcado", () => {
  const ahora = Date.parse("2026-12-03T15:00:00Z");
  const marca = "2026-12-03T14:30:00Z";
  const fallido = { desde: "2026-12-03T14:50:00Z", minutos: 10, noLlego: "Message undeliverable" };
  assert.equal(yaAtendido({ ...fallido, delCliente: false }, 1, marca, ahora), true);
  // Si el último mensaje es del cliente, o no se sabe, manda la hora como siempre.
  assert.equal(yaAtendido({ ...fallido, delCliente: true }, 1, marca, ahora), false);
  assert.equal(yaAtendido(fallido, 1, marca, ahora), false);
  // Sin marca, sigue pendiente: la asesora tiene que verlo.
  assert.equal(yaAtendido({ ...fallido, delCliente: false }, 1, null, ahora), false);
});

test("sin responder: dice cuántos entrega iComfly para avisar si faltan", () => {
  const r = sinResponderDe({ total: 80, pendientes: [{ conversation_id: 1, minutos_sin_respuesta: 5 }], respuestas_que_no_llegaron: [{ conversation_id: 2 }] });
  assert.deepEqual([r.total, r.entregados, r.chats.length], [80, 1, 2]);
});

test("marcado como no leído: vuelve a la lista aunque ya se le contestó, y el que ya esperaba solo se señala", () => {
  const base = { tiendaId: "t1", tienda: "Kenku", conversacion: 1, nombre: "Ana", ultimo: "x", minutos: 5, desde: null, noLlego: null, cola: "1958", cuenta: 3, botApagado: false, apagadoPor: null, apagadoEn: null, comprobado: true };
  const marca = (conversacion: number) => ({ tiendaId: "t1", tienda: "Kenku", conversacion, por: "Karelys", nombre: "Luis", telefono: "50760005732" });
  const r = conNoLeidos([base], [marca(1), marca(2)], new Map());
  assert.deepEqual(r.map((c) => [c.conversacion, c.noLeidoPor, c.cuenta, c.cola, c.nombre]), [[1, "Karelys", 3, "1958", "Ana"], [2, "Karelys", 1, "5732", "Luis"]]);
  assert.equal(colaDeConversacion({ contacto: { phone_number: "•••••1958" } }), "1958");
  assert.equal(colaDeConversacion({}), null);
});

test("los pedidos de cada chat: por el número completo sin mirar el nombre; sin él, por el final del teléfono y el nombre", () => {
  const chat = (conversacion: number, cola: string | null, nombre: string, clave: string | null = null, tiendaId = "t1") => ({ tiendaId, conversacion, cola, nombre, clave });
  const pedido = (id: string, nombre: string, clave: string, fecha: string, tiendaId = "t1") => ({ id, tiendaId, nombre, cola: clave.slice(-4), clave, fecha });
  const r = pedidosDeCadaChat(
    [chat(1, "1958", "Ana"), chat(2, "1958", "🙂"), chat(3, null, "Ana"), chat(4, "5732", "Luis", null, "t2"), chat(5, "1958", "ACD", "68481958"), chat(6, "1958", "Ana", "60001958")],
    [pedido("viejo", "Ana Ruiz", "68481958", "2026-11-01"), pedido("nuevo", "Ana Ruiz", "68481958", "2026-12-01"), pedido("otro", "Luis Paz", "60005732", "2026-12-02")],
  );
  assert.deepEqual([...r], [["t1:1", ["nuevo", "viejo"]], ["t1:5", ["nuevo", "viejo"]]]);
});

test("el pedido que se nombra en el chat: el más reciente, y solo si dice pedido u orden", () => {
  const m = (...t: string[]) => t.map((texto) => ({ texto }));
  assert.equal(pedidoCitado(m("Modificar mi pedido", "¡Hola! mi nombre es Vielka Vega, hice el pedido *#45054* desde la página.", "¿Cuándo llega?")), "45054");
  assert.equal(pedidoCitado(m("Pedido #2306 confirmado", "mi orden es la 2310, no esa")), "2310");
  assert.equal(pedidoCitado(m("Vivo en la casa #1234, calle 50", "son $32.90", "mi número es 6848-1958")), null);
  assert.equal(pedidoCitado(m("quiero hacer un pedido, llamen al 68481958")), null);
  assert.equal(pedidoCitado([]), null);
});

test("otro canal (Instagram) no cuenta como WhatsApp sin responder", () => {
  const otros = deOtroCanal({ conversaciones: [{ id: 1, platform: "whatsapp" }, { id: 2, platform: "instagram" }, { id: 3 }] });
  assert.deepEqual([...otros], [2]);
  const r = sinResponderDe({ total: 4, pendientes: [{ conversation_id: 1 }, { conversation_id: 2 }, { conversation_id: 3 }, { conversation_id: 9, platform: "messenger" }], respuestas_que_no_llegaron: [{ conversation_id: 2 }] }, otros);
  assert.deepEqual(r.chats.map((c) => c.conversacion).sort(), [1, 3]);
  assert.deepEqual([r.total, r.entregados], [2, 2]);
});

test("sin número y sin ser de WhatsApp según las recientes: sale; el que no se ha abierto se queda", () => {
  const c = (conversacion: number, cola: string | null) => ({ tiendaId: "t1", conversacion, cola });
  const r = sinOtrosCanales([c(1, "1958"), c(2, null), c(3, null), c(4, null)], new Set(["t1:1", "t1:2", "t1:4"]), new Set(["t1:4"]));
  assert.deepEqual(r.map((x) => x.conversacion), [1, 3, 4]);
});

test("soloCortesiaAlFinal: un «ok gracias» al final no pide respuesta; una pregunta sí", async () => {
  const { soloCortesiaAlFinal } = await import("./por-atender");
  const m = (id: number, de: "cliente" | "tienda", texto: string) => ({ id, de, texto, tipo: "text", vistoEn: null } as never);
  assert.equal(soloCortesiaAlFinal([m(1, "tienda", "¡Qué dicha! Que la disfrutes"), m(2, "cliente", "Ok gracias")]), true);
  assert.equal(soloCortesiaAlFinal([m(1, "cliente", "¿cuándo llega?"), m(2, "cliente", "gracias")]), false);
  assert.equal(soloCortesiaAlFinal([m(1, "cliente", "gracias"), m(2, "tienda", "de nada")]), false);
});

test("soloCortesiaAlFinal: también mira lo anterior al «gracias»: una consulta que solo respondió el bot sigue pendiente", async () => {
  const { soloCortesiaAlFinal, consultaSinPersonaAntes, sueleSerConsulta } = await import("./por-atender");
  const m = (id: number, de: "cliente" | "equipo" | "bot", texto: string, extra: Record<string, unknown> = {}) =>
    ({ id, conversacionId: 1, de, tipo: "text", texto, estado: null, mediaUrl: null, mediaTipo: null, transcripcion: null, vistoEn: null, autor: null, ...extra }) as Parameters<typeof soloCortesiaAlFinal>[0][number];
  const ana = { autor: "Ana", autorDesde: "sistema" };
  // El cliente solo contestó datos al bot y dio las gracias: nada pendiente.
  assert.equal(soloCortesiaAlFinal([m(1, "bot", "¿Me das un punto de referencia?"), m(2, "cliente", "Casa blanca cerca del mini súper"), m(3, "bot", "Listo, guardado"), m(4, "cliente", "Gracias")]), true);
  // Preguntó algo, el bot contestó y dio las gracias: una persona tiene que verlo.
  assert.equal(soloCortesiaAlFinal([m(1, "cliente", "¿Puedo cambiar la dirección?"), m(2, "bot", "Claro, dime la nueva"), m(3, "cliente", "Ok gracias")]), false);
  assert.equal(soloCortesiaAlFinal([m(1, "cliente", "Mi pedido no me ha llegado"), m(2, "bot", "Va en camino"), m(3, "cliente", "Ok")]), false);
  // Mandó una foto o un audio y el bot respondió: también.
  assert.equal(soloCortesiaAlFinal([m(1, "cliente", "", { tipo: "image" }), m(2, "bot", "Recibido"), m(3, "cliente", "Gracias")]), false);
  assert.equal(soloCortesiaAlFinal([m(1, "cliente", "Mi comprobante", { tipo: "image" }), m(2, "bot", "Recibido"), m(3, "cliente", "Gracias")]), false);
  // Si una persona ya le respondió después de la consulta, lo de antes no cuenta.
  assert.equal(soloCortesiaAlFinal([m(1, "cliente", "¿Cuándo llega?"), m(2, "equipo", "Mañana", ana), m(3, "cliente", "Ok gracias")]), true);
  // Una consulta anterior a la última respuesta de una persona ya se atendió: tampoco se mira más atrás.
  assert.equal(consultaSinPersonaAntes([m(1, "cliente", "¿Cuándo llega?"), m(2, "equipo", "Mañana", ana), m(3, "cliente", "Datos de mi casa"), m(4, "bot", "Guardado"), m(5, "cliente", "Gracias")]), false);
  assert.equal(sueleSerConsulta("Casa chocolate con blanco cerca del mini súper"), false);
  assert.equal(sueleSerConsulta("Quiero cambiar el color"), true);
  assert.equal(sueleSerConsulta("cuanto cuesta el envio"), true);
});

test("decidirMarcarLeido: solo se marca lo que una persona atendió; lo del bot, una pregunta o una respuesta que no llegó, no", async () => {
  const { decidirMarcarLeido } = await import("./por-atender");
  const m = (id: number, de: "cliente" | "equipo" | "bot", texto: string, extra: Record<string, unknown> = {}) =>
    ({ id, conversacionId: 1, de, tipo: "text", texto, estado: null, mediaUrl: null, mediaTipo: null, transcripcion: null, vistoEn: null, autor: null, ...extra }) as Parameters<typeof decidirMarcarLeido>[0][number];
  const ana = { autor: "Ana", autorDesde: "sistema" };
  assert.equal(decidirMarcarLeido([]), "sin_mensajes");
  // Una persona respondió y el cliente dio las gracias: se marca.
  assert.equal(decidirMarcarLeido([m(1, "cliente", "Hola, cuándo llega?"), m(2, "equipo", "Mañana", ana), m(3, "cliente", "Ok")]), "marcar");
  // Solo el bot respondió y el cliente dio las gracias («la modificación ya quedó lista»): no se marca.
  assert.equal(decidirMarcarLeido([m(1, "cliente", "Cámbieme la dirección"), m(2, "bot", "Listo, ya quedó"), m(3, "cliente", "Gracias")]), "solo_bot");
  // El último mensaje es del bot: no se marca.
  assert.equal(decidirMarcarLeido([m(1, "cliente", "Hola"), m(2, "bot", "Hola, te ayudo", { estado: "delivered" })]), "solo_bot");
  // El último es de una persona (en el sistema o escrito directo en iComfly): se marca.
  assert.equal(decidirMarcarLeido([m(1, "cliente", "Hola"), m(2, "equipo", "Te ayudo", { ...ana, estado: "delivered" })]), "marcar");
  assert.equal(decidirMarcarLeido([m(1, "cliente", "Hola"), m(2, "equipo", "Te ayudo", { origenSinNombre: "persona" })]), "marcar");
  // Un flujo, un envío automático o un mensaje del equipo sin saber quién: no cuenta como persona.
  assert.equal(decidirMarcarLeido([m(1, "cliente", "Hola"), m(2, "equipo", "Tu guía", { origenSinNombre: "flujo" })]), "solo_bot");
  assert.equal(decidirMarcarLeido([m(1, "cliente", "Hola"), m(2, "equipo", "Tu guía", { autor: "Sistema (guía de SISCORE)" })]), "solo_bot");
  assert.equal(decidirMarcarLeido([m(1, "cliente", "Hola"), m(2, "equipo", "Dato", { autor: "Confirmación con IA" })]), "solo_bot");
  assert.equal(decidirMarcarLeido([m(1, "cliente", "Hola"), m(2, "equipo", "Algo")]), "solo_bot");
  // Una pregunta del cliente o una respuesta que no llegó: lo ve una persona.
  assert.equal(decidirMarcarLeido([m(1, "cliente", "Gracias"), m(2, "cliente", "Una pregunta, no lo pueden dejar en Servientrega?")]), "pide_persona");
  assert.equal(decidirMarcarLeido([m(1, "cliente", "Hola"), m(2, "equipo", "Hola", { ...ana, estado: "failed" })]), "pide_persona");
  assert.equal(decidirMarcarLeido([m(1, "cliente", "", { tipo: "image" })]), "pide_persona");
  // Una nota interna entre medias no cambia quién respondió.
  assert.equal(decidirMarcarLeido([m(1, "equipo", "Te ayudo", ana), m(2, "equipo", "Nota interna", { tipo: "note" }), m(3, "cliente", "Ok gracias")]), "marcar");
  // El cliente da las gracias a un chat que nadie le respondió: no hay nada del bot que verificar.
  assert.equal(decidirMarcarLeido([m(1, "cliente", "Ok gracias")]), "marcar");
});

test("quién escribió el último mensaje: el cliente, la IA o el equipo", () => {
  assert.equal(quienEscribio("contact"), "cliente");
  assert.equal(quienEscribio("Contact"), "cliente");
  assert.equal(quienEscribio("bot"), "ia");
  assert.equal(quienEscribio("ai"), "ia");
  assert.equal(quienEscribio("assistant"), "ia");
  assert.equal(quienEscribio("agent"), "equipo");
  assert.equal(quienEscribio("admin"), "equipo");
  assert.equal(quienEscribio(""), null);
  assert.equal(quienEscribio(undefined), null);
});

test("los chats recientes dicen quién escribió el último mensaje", () => {
  const r = recientesDe({ conversaciones: [{ id: 1, display_name: "Ana", last_message_sender: "contact" }, { id: 2, display_name: "Luis", last_message_sender: "bot" }, { id: 3, display_name: "Eva", last_message_sender: "agent" }] }, Date.now());
  assert.equal(r.get(1)?.ultimoDe, "cliente");
  assert.equal(r.get(2)?.ultimoDe, "ia");
  assert.equal(r.get(3)?.ultimoDe, "equipo");
  assert.equal(r.get(2)?.espera, false);
});

test("la página de chats: total, si hay más y desde dónde seguir", () => {
  assert.deepEqual(paginaDe({ total: 7585, hay_mas: true, siguiente: "abc.DEF_123=" }), { total: 7585, hayMas: true, siguiente: "abc.DEF_123=", sinCursor: false });
  assert.deepEqual(paginaDe({ total: 40, hay_mas: false }), { total: 40, hayMas: false, siguiente: null, sinCursor: false });
  // Sin cursor no hay a dónde seguir, aunque diga que hay más: se distingue del final de la lista.
  assert.equal(paginaDe({ total: 10, hay_mas: true }).hayMas, false);
  assert.equal(paginaDe({ total: 10, hay_mas: true }).sinCursor, true);
  assert.deepEqual(paginaDe(null), { total: null, hayMas: false, siguiente: null, sinCursor: false });
});

test("los chats recientes dicen si iComfly tiene apagada la IA o pide una persona", () => {
  const r = recientesDe({ conversaciones: [{ id: 1, display_name: "Ana", respuesta_automatica_desactivada: true, requerimiento_humano: { activo: true } }, { id: 2, display_name: "Luis", requerimiento_humano: { activo: false } }] }, Date.now());
  assert.equal(r.get(1)?.iaApagada, true);
  assert.equal(r.get(1)?.pideHumano, true);
  assert.equal(r.get(2)?.iaApagada, false);
  assert.equal(r.get(2)?.pideHumano, false);
});
