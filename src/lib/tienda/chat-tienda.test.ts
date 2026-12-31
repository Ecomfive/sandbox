import assert from "node:assert/strict";
import test from "node:test";
import { avisoDeGuia, colaTelefono, conLoNuestro, conRemitentes, esPlantilla, personaDelRemitente, remitenteDeIcomfly, nombresCoinciden, pendientesPorPedido, esErrorDeVentana, mensajesDeIcomfly, quienDe, rellenarPlantilla, telefonoParaIcomfly, variablesDePlantilla, ventana24 } from "./chat-tienda";

test("de quién es cada mensaje", () => {
  assert.equal(quienDe({ direction: "inbound", sender_type: "contact" }), "cliente");
  assert.equal(quienDe({ direction: "outbound", sender_type: "bot" }), "bot");
  assert.equal(quienDe({ direction: "outbound", sender_type: "agent" }), "equipo");
  assert.equal(quienDe({ direction: "outbound", sender_type: "user" }), "equipo");
});

test("los mensajes de iComfly, del más viejo al más nuevo, con lo que anota el sistema", () => {
  const datos = {
    contacto: { phone_number: "•••1958" },
    mensajes: [
      { id: 30, conversation_id: 7, content: "¿Me lo confirmas?", message_type: "template", sender_type: "bot", direction: "outbound", status: "read", created_at: {} },
      { id: 28, conversation_id: 7, content: "Hola", message_type: "text", sender_type: "contact", direction: "inbound", status: null, created_at: {} },
      { id: "x", content: "sin id" },
    ],
  };
  const m = mensajesDeIcomfly(datos);
  assert.deepEqual(m.map((x) => [x.id, x.de, x.tipo]), [[28, "cliente", "text"], [30, "bot", "template"]]);
  const con = conLoNuestro(m, new Map([[30, { vistoEn: "2026-11-13T15:00:00Z", autor: null }]]));
  assert.equal(con[1].vistoEn, "2026-11-13T15:00:00Z");
  assert.equal(con[0].vistoEn, null);
  assert.deepEqual(mensajesDeIcomfly(null), []);
});

test("el teléfono como lo pide iComfly", () => {
  assert.equal(telefonoParaIcomfly("6848-1958", "PA"), "50768481958");
  assert.equal(telefonoParaIcomfly("+507 6848 1958", "PA"), "50768481958");
  assert.equal(telefonoParaIcomfly("50768481958", "PA"), "50768481958");
  assert.equal(telefonoParaIcomfly("8569 3612", "CR"), "50685693612");
  assert.equal(telefonoParaIcomfly("+57 300 123 4567", "PA"), "573001234567");
  assert.equal(telefonoParaIcomfly("123", "PA"), null);
  assert.equal(telefonoParaIcomfly(null, "PA"), null);
});

test("la ventana de 24 horas", () => {
  const ahora = Date.parse("2026-11-13T15:00:00Z");
  const m = (de: "cliente" | "bot", vistoEn: string | null) => ({ id: 1, conversacionId: 1, de, tipo: "text", texto: "", estado: null, mediaUrl: null, mediaTipo: null, transcripcion: null, vistoEn, autor: null });
  assert.equal(ventana24([m("cliente", "2026-11-13T10:00:00Z"), m("bot", null)], ahora), "abierta");
  assert.equal(ventana24([m("cliente", "2026-11-11T10:00:00Z")], ahora), "cerrada");
  assert.equal(ventana24([m("cliente", null)], ahora), "sin_hora");
  assert.equal(ventana24([m("bot", null)], ahora), "cerrada");
  assert.equal(esErrorDeVentana("Message failed: outside the 24h window"), true);
  assert.equal(esErrorDeVentana("Teléfono no válido"), false);
});

test("la hora de iComfly manda sobre la de cuando el sistema vio el mensaje", () => {
  const m = mensajesDeIcomfly({ mensajes: [{ id: 5, content: "Hola", direction: "inbound", created_at: "2026-12-07T22:17:00Z" }] });
  const [con] = conLoNuestro(m, new Map([[5, { vistoEn: "2026-12-09T14:10:00Z", autor: null }]]));
  assert.equal(con.vistoEn, "2026-12-07T22:17:00Z");
  assert.equal(con.aprox, false);
});

test("caso del pedido #148635: un mensaje del 7 de diciembre visto el 9 ya no deja la ventana abierta", () => {
  // El chat se leyó el 7 a las 12:38; el cliente escribió ese día a las 5:17 p. m. y nadie volvió a abrirlo hasta el 9 a las 9:10 a. m.
  const base = { conversacionId: 1, estado: null, mediaUrl: null, mediaTipo: null, transcripcion: null, autor: null };
  const crudos = [
    { ...base, id: 1, de: "bot" as const, tipo: "text", texto: "…quedo atenta", vistoEn: null },
    { ...base, id: 2, de: "cliente" as const, tipo: "text", texto: "Si después de las 5pm", vistoEn: null },
    { ...base, id: 3, de: "bot" as const, tipo: "text", texto: "Perfecto, Carlos", vistoEn: null },
  ];
  const nuestros = new Map([
    [1, { vistoEn: "2026-12-07T16:38:00Z", autor: null }],
    [2, { vistoEn: "2026-12-09T13:10:00Z", autor: null }],
    [3, { vistoEn: "2026-12-09T13:10:00Z", autor: null }],
  ]);
  const ms = conLoNuestro(crudos, nuestros);
  assert.equal(ms[1].aprox, true);
  // El 9 a las 3 p. m.: la hora «vista» dice 6 horas, pero pudo llegar el 7: sin la hora de iComfly no se afirma que esté abierta y solo se deja una plantilla.
  assert.equal(ventana24(ms, Date.parse("2026-12-09T15:00:00Z")), "sin_hora");
  // Un mensaje nuestro (sin plantilla) que WhatsApp no entregó la cierra.
  const conFallo = [...ms, { ...base, id: 4, de: "equipo" as const, tipo: "text", texto: "Saludos Carlos", estado: "failed", vistoEn: "2026-12-09T14:14:00Z", autor: "Ana" }];
  assert.equal(ventana24(conFallo, Date.parse("2026-12-09T15:00:00Z")), "cerrada");
  // Una plantilla fallida por otra causa no la cierra.
  const conPlantilla = [...ms, { ...base, id: 4, de: "equipo" as const, tipo: "template", texto: "x", estado: "failed", vistoEn: null, autor: "Ana" }];
  assert.equal(ventana24(conPlantilla, Date.parse("2026-12-09T15:00:00Z")), "sin_hora");
});

test("con la hora exacta de iComfly la ventana se decide por ella, y sin hora exacta solo hay plantillas", () => {
  const base = { conversacionId: 1, estado: null, mediaUrl: null, mediaTipo: null, transcripcion: null, autor: null };
  const exacto = mensajesDeIcomfly({ mensajes: [{ id: 1, content: "Hola", direction: "inbound", created_at: "2026-12-09T13:05:00Z" }] });
  assert.equal(ventana24(exacto, Date.parse("2026-12-10T10:00:00Z")), "abierta");
  assert.equal(ventana24(exacto, Date.parse("2026-12-10T14:00:00Z")), "cerrada");
  // Una hora puesta por el sistema (aunque sea reciente) no basta.
  const visto = conLoNuestro([{ ...base, id: 1, de: "cliente" as const, tipo: "text", texto: "b", vistoEn: null }], new Map([[1, { vistoEn: "2026-12-09T13:05:00Z", autor: null }]]));
  assert.equal(ventana24(visto, Date.parse("2026-12-09T14:00:00Z")), "sin_hora");
});

test("plantillas: sus variables y cómo se ven rellenas", () => {
  assert.deepEqual(variablesDePlantilla("Hola {{1}}, tu pedido {{2}} va con {{ 3 }} y {{1}}"), [1, 2, 3]);
  assert.equal(rellenarPlantilla("Hola {{1}}, tu pedido {{2}}", ["Ana"]), "Hola Ana, tu pedido {{2}}");
});

test("el numerito de WhatsApp va con el pedido del cliente correcto", () => {
  assert.equal(colaTelefono("•••••••5732"), "5732");
  assert.equal(colaTelefono("6848-1958"), "1958");
  assert.equal(colaTelefono(null), null);
  const filas = [
    { id: "a", cliente: "Tilsia Castillo", colaTel: "5732" },
    { id: "b", cliente: "Tilsia Castillo", colaTel: "5732" },
    { id: "c", cliente: "Ana Pérez", colaTel: "1111" },
    { id: "d", cliente: "Luis Gómez", colaTel: "1111" },
    { id: "e", cliente: "Rosa Díaz", colaTel: "2222" },
    { id: "f", cliente: "Sin chat", colaTel: "9999" },
  ];
  const r = pendientesPorPedido(filas, [
    { cola: "5732", nombre: "🙂", cuenta: 3 },
    { cola: "1111", nombre: "Ana", cuenta: 2 },
    { cola: "2222", nombre: "Rosa -", cuenta: 0 },
    { cola: "3333", nombre: "Nadie", cuenta: 5 },
    { cola: null, nombre: "Ana", cuenta: 9 },
  ]);
  // «🙂» no coincide con el nombre: aunque solo Tilsia termine en 5732, no lleva numerito. Sin mensajes por responder, nada.
  assert.deepEqual(r, { c: 2 });
  assert.deepEqual(pendientesPorPedido(filas, [{ cola: "5732", nombre: "Tilsia", cuenta: 3 }]), { a: 3, b: 3 });
  assert.deepEqual(pendientesPorPedido(filas, [{ cola: "1111", nombre: "🙂", cuenta: 4 }]), {});
  // Con los pedidos que el servidor encontró por el número, el nombre no importa.
  assert.deepEqual(pendientesPorPedido(filas, [{ cola: "1111", nombre: "ACD", cuenta: 2, pedidoIds: ["d", "fuera"] }]), { d: 2 });
  // Un chat de una tienda no marca el pedido de otra.
  const dos = [{ id: "k", cliente: "Rosa", colaTel: "2222", tiendaId: "t1" }, { id: "n", cliente: "Rosa", colaTel: "2222", tiendaId: "t2" }];
  assert.deepEqual(pendientesPorPedido(dos, [{ cola: "2222", nombre: "Rosa", cuenta: 1, tiendaId: "t2" }]), { n: 1 });
});

test("dos nombres coinciden si comparten una palabra de 3 letras o más, sin acentos", () => {
  assert.ok(nombresCoinciden("Dori Peres", "dori peres 🥰"));
  assert.ok(nombresCoinciden("María José Pérez", "jose perez"));
  assert.ok(!nombresCoinciden("Ana Ruiz", "Yoleth"));
  assert.ok(!nombresCoinciden("", "Yoleth"));
});

test("el WhatsApp de la guía: fallido si WhatsApp lo rechazó, ok si algún mensaje con la guía salió", () => {
  const base = { conversacionId: 1, mediaUrl: null, mediaTipo: null, transcripcion: null, vistoEn: null, autor: null };
  const guia = "7224190381";
  const texto = { ...base, id: 1, de: "bot" as const, tipo: "text", texto: `Hola 👋 Número de guía: ${guia}`, estado: "failed" };
  assert.equal(avisoDeGuia([texto], guia), "fallido");
  assert.equal(avisoDeGuia([{ ...texto, estado: "delivered" }], guia), "ok");
  // Si el texto falló pero después salió la plantilla con la guía, está bien.
  assert.equal(avisoDeGuia([texto, { ...base, id: 2, de: "bot" as const, tipo: "template", texto: `guía ${guia}`, estado: "sent" }], guia), "ok");
  assert.equal(avisoDeGuia([{ ...base, id: 3, de: "cliente" as const, tipo: "text", texto: guia, estado: null }], guia), "sin_mensaje", "lo que dice el cliente no cuenta");
  assert.equal(avisoDeGuia([], guia), "sin_mensaje");
});

test("el límite de seguridad del conector de iComfly: segundos de espera o null si es otro error", async () => {
  const { limiteDeIcomfly, textoLimiteIcomfly } = await import("./chat-tienda");
  const real = "Límite de seguridad del conector (no es una falla ni una caída de iComfly): máximo 3 mensajes cada 2 min al mismo número. Espera ~38s. Cupo del conector en las últimas 24 h: 40 de 100.";
  assert.deepEqual(limiteDeIcomfly(real), { esperaSeg: 38 });
  assert.deepEqual(limiteDeIcomfly("Vas muy rápido. Espera ~7s antes del siguiente mensaje"), { esperaSeg: 7 });
  assert.deepEqual(limiteDeIcomfly("Límite de seguridad del conector"), { esperaSeg: 30 });
  assert.deepEqual(limiteDeIcomfly("Límite de seguridad. Espera ~900s"), { esperaSeg: 180 });
  assert.equal(limiteDeIcomfly("Teléfono no válido"), null);
  assert.equal(limiteDeIcomfly(undefined), null);
  assert.match(textoLimiteIcomfly(38), /Podrás enviar de nuevo en 38 s/);
});

const PERSONAS = [
  { nombre: "Ana Pérez", email: "ana@ecomfive.com" },
  { nombre: "Luis Gómez", email: "luis@ecomfive.com" },
  { nombre: "Luisa Gómez", email: "luisa@ecomfive.com" },
  { nombre: "Beatriz", email: "beatriz@ecomfive.com" },
];

test("quién escribió un mensaje según iComfly: un nombre, un correo o un objeto; un rol no cuenta", () => {
  assert.deepEqual(remitenteDeIcomfly({ sender_name: "Ana Pérez" }), { nombre: "Ana Pérez", email: null });
  assert.deepEqual(remitenteDeIcomfly({ agent: { name: "Ana", email: "ANA@ecomfive.com" } }), { nombre: "Ana", email: "ana@ecomfive.com" });
  assert.deepEqual(remitenteDeIcomfly({ sent_by: "ana@ecomfive.com" }), { nombre: null, email: "ana@ecomfive.com" });
  assert.deepEqual(remitenteDeIcomfly({ user: { full_name: "Luis Gómez" } }), { nombre: "Luis Gómez", email: null });
  assert.equal(remitenteDeIcomfly({ sender: "bot", sender_type: "bot" }), null);
  assert.equal(remitenteDeIcomfly({ sender: "agent", user: "12345" }), null);
  assert.equal(remitenteDeIcomfly({ content: "hola", direction: "outbound" }), null);
});

test("el remitente de iComfly se cruza con nuestros usuarios: por correo, por nombre y sin adivinar", () => {
  assert.deepEqual(personaDelRemitente({ nombre: null, email: "luis@ecomfive.com" }, PERSONAS), { nombre: "Luis Gómez", delSistema: true });
  assert.deepEqual(personaDelRemitente({ nombre: "ana perez", email: null }, PERSONAS), { nombre: "Ana Pérez", delSistema: true });
  assert.deepEqual(personaDelRemitente({ nombre: "Ana", email: null }, PERSONAS), { nombre: "Ana Pérez", delSistema: true });
  // Un apellido suelto no identifica a nadie (hay dos Gómez).
  assert.deepEqual(personaDelRemitente({ nombre: "Gómez", email: null }, PERSONAS), { nombre: "Gómez", delSistema: false });
  // Un nombre completo igual manda sobre uno más largo parecido.
  assert.deepEqual(personaDelRemitente({ nombre: "Luis Gómez", email: null }, PERSONAS), { nombre: "Luis Gómez", delSistema: true });
  // Alguien que no está en el sistema: se muestra lo que dice iComfly.
  assert.deepEqual(personaDelRemitente({ nombre: "Soporte iComfly", email: null }, PERSONAS), { nombre: "Soporte iComfly", delSistema: false });
  assert.deepEqual(personaDelRemitente({ nombre: null, email: "otro@fuera.com" }, PERSONAS), { nombre: "otro", delSistema: false });
});

test("los mensajes escritos en iComfly muestran quién fue; lo anotado desde el sistema manda y el correo no llega al navegador", () => {
  const ms = mensajesDeIcomfly({
    mensajes: [
      { id: 1, direction: "inbound", sender_type: "contact", content: "hola" },
      { id: 2, direction: "outbound", sender_type: "bot", content: "bot", sender_name: "Bot" },
      { id: 3, direction: "outbound", sender_type: "agent", content: "directo", agent: { name: "Beatriz", email: "beatriz@ecomfive.com" } },
      { id: 4, direction: "outbound", sender_type: "agent", content: "desde aquí", sender_name: "Luis Gómez" },
      { id: 5, direction: "outbound", sender_type: "agent", content: "sin dato" },
    ],
  });
  assert.equal(ms[2].remitente?.email, "beatriz@ecomfive.com");
  const con = conRemitentes(conLoNuestro(ms, new Map([[4, { vistoEn: "2026-12-18T15:00:00Z", autor: "Ana Pérez" }]])), PERSONAS);
  assert.equal(con[0].autor, null);
  assert.equal(con[1].autor, null);
  assert.equal(con[2].autor, "Beatriz");
  assert.equal(con[2].autorDesde, "icomfly");
  assert.equal(con[3].autor, "Ana Pérez");
  assert.equal(con[3].autorDesde, "sistema");
  assert.equal(con[4].autor, null);
  for (const m of con) assert.ok(!("remitente" in m), "el remitente crudo no sale del servidor");
});

// El aviso real del 23 dic 2026 (#44767 de Nuvo): tras 2 mensajes sin respuesta, 1 cada 2 min. Habla del «cupo de las últimas 24 h», y por eso se tomaba por la ventana de 24 h.
const AVISO_44767 =
  "Límite de seguridad del conector (no es una falla ni una caída de iComfly): el cliente no ha respondido los últimos 2 mensajes; a partir del 3.º seguido sin respuesta va 1 mensaje cada 2 min al mismo número. Espera ~27s. Cupo del conector en las últimas 24 h: quedan 1.834 de 2.000 mensajes; 161 de 200 contactos nuevos del tope base. Los cupos no se suben: protegen la calidad de tu número en Meta.";

test("el aviso del límite no es un error de la ventana de 24 h, aunque hable de 24 h", async () => {
  const { esErrorDeVentana, limiteDeIcomfly } = await import("./chat-tienda");
  assert.equal(esErrorDeVentana(AVISO_44767), false);
  assert.deepEqual(limiteDeIcomfly(AVISO_44767), { esperaSeg: 27 });
  // Lo que sí es de la ventana sigue siéndolo.
  assert.equal(esErrorDeVentana("Message failed: outside the 24h window"), true);
  assert.equal(esErrorDeVentana("(#131047) Re-engagement message"), true);
  assert.equal(esErrorDeVentana("Fuera de la ventana de 24 horas: usa una plantilla"), true);
  // Una falla pasajera tampoco.
  assert.equal(esErrorDeVentana("iComfly está lento o caído (502). Cupo de la plantilla…"), false);
});

test("el aviso del límite se lee completo: la racha, la espera y los cupos", async () => {
  const { detalleDeLimiteDeIcomfly } = await import("./chat-tienda");
  assert.deepEqual(detalleDeLimiteDeIcomfly(AVISO_44767), {
    esperaSeg: 27,
    sinRespuesta: 2,
    apartirDel: 3,
    unoCadaSeg: 120,
    rafaga: null,
    cupoMensajes: { quedan: 1834, total: 2000 },
    cupoContactos: { quedan: 161, total: 200 },
  });
  const antiguo = detalleDeLimiteDeIcomfly("Límite de seguridad del conector: máximo 3 mensajes cada 2 min al mismo número. Espera ~38s. Cupo del conector en las últimas 24 h: 40 de 100.");
  assert.deepEqual(antiguo?.rafaga, { mensajes: 3, cadaSeg: 120 });
  assert.equal(antiguo?.cupoMensajes, null);
  assert.equal(detalleDeLimiteDeIcomfly("Teléfono no válido"), null);
});

test("el límite se explica a una persona, sin decir que pasaron 24 horas", async () => {
  const { explicarLimiteDeIcomfly } = await import("./chat-tienda");
  const texto = explicarLimiteDeIcomfly(AVISO_44767);
  assert.match(texto, /no ha respondido tus últimos 2 mensajes/);
  assert.match(texto, /desde el 3\.º seguido, iComfly deja pasar 1 cada 2 min/);
  assert.match(texto, /Faltaban ~27 s/);
  assert.match(texto, /quedan 1\.834 de 2\.000 mensajes y de contactos nuevos, 161 de 200/);
  assert.match(texto, /el cupo no es el problema/);
  assert.doesNotMatch(texto, /Pasaron más de 24 horas/);
  assert.match(explicarLimiteDeIcomfly("Límite de seguridad. Cupo del conector en las últimas 24 h: quedan 0 de 2.000 mensajes"), /se acabó/);
  assert.equal(explicarLimiteDeIcomfly("Teléfono no válido"), "Teléfono no válido");
});

test("las reglas del límite se aprenden de lo que dice iComfly", async () => {
  const { aprenderReglasDeLimite, REGLAS_DE_LIMITE } = await import("./chat-tienda");
  assert.deepEqual(aprenderReglasDeLimite(REGLAS_DE_LIMITE, "Teléfono no válido"), REGLAS_DE_LIMITE);
  assert.deepEqual(aprenderReglasDeLimite(REGLAS_DE_LIMITE, AVISO_44767), REGLAS_DE_LIMITE);
  const otra = aprenderReglasDeLimite(REGLAS_DE_LIMITE, "Límite de seguridad: el cliente no ha respondido los últimos 3 mensajes; a partir del 4.º seguido sin respuesta va 1 mensaje cada 90 s. Espera ~5s.");
  assert.deepEqual(otra.sinRespuesta, { mensajes: 3, cadaSeg: 90 });
  assert.deepEqual(aprenderReglasDeLimite(REGLAS_DE_LIMITE, "Límite de seguridad: máximo 3 mensajes cada 2 min al mismo número.").rafaga, { mensajes: 3, cadaSeg: 120 });
});

test("se sabe de antemano cuánto esperar para el tercer mensaje seguido sin respuesta", async () => {
  const { esperaPrevista, REGLAS_DE_LIMITE } = await import("./chat-tienda");
  const base = { conversacionId: 1, mediaUrl: null, mediaTipo: null, transcripcion: null, autor: null };
  const ahora = Date.parse("2026-12-23T19:30:00Z");
  const hace = (seg: number) => new Date(ahora - seg * 1000).toISOString();
  const mio = (id: number, seg: number, extra = {}) => ({ ...base, id, de: "equipo" as const, tipo: "text", texto: "x", estado: "sent", autor: "Diana", autorDesde: "sistema" as const, vistoEn: hace(seg), ...extra });
  const cliente = { ...base, id: 1, de: "cliente" as const, tipo: "text", texto: "hola", estado: null, vistoEn: hace(5000) };
  // Dos mensajes nuestros sin respuesta, el último hace 20 s: el tercero espera lo que falta de los 2 min (+1 s de margen).
  assert.equal(esperaPrevista([cliente, mio(2, 60), mio(3, 20)], ahora, REGLAS_DE_LIMITE), 101);
  // Pasados los 2 min, ya se puede.
  assert.equal(esperaPrevista([cliente, mio(2, 300), mio(3, 200)], ahora, REGLAS_DE_LIMITE), 0);
  // Con un solo mensaje nuestro, no hay nada que esperar.
  assert.equal(esperaPrevista([cliente, mio(2, 5)], ahora, REGLAS_DE_LIMITE), 0);
  // Si el cliente respondió después, la racha empieza de nuevo.
  assert.equal(esperaPrevista([cliente, mio(2, 60), mio(3, 20), { ...cliente, id: 4, vistoEn: hace(10) }], ahora, REGLAS_DE_LIMITE), 0);
  // Lo que mandó esta página y todavía no se ve en la conversación también cuenta.
  assert.equal(esperaPrevista([cliente, mio(2, 60)], ahora, REGLAS_DE_LIMITE, [ahora - 10_000]), 111);
  // Lo del bot, lo escrito directo en iComfly, lo fallido y lo de hora aproximada no cuentan: ante la duda se manda y el aviso real de iComfly corrige.
  assert.equal(esperaPrevista([cliente, mio(2, 60, { de: "bot" as const }), mio(3, 20, { autorDesde: "icomfly" as const }), mio(4, 15, { estado: "failed" }), mio(5, 10, { aprox: true })], ahora, REGLAS_DE_LIMITE), 0);
  // La ráfaga aprendida («máximo 3 cada 2 min») también se prevé, aunque el cliente haya respondido.
  const reglas = { ...REGLAS_DE_LIMITE, rafaga: { mensajes: 3, cadaSeg: 120 } };
  assert.equal(esperaPrevista([cliente, mio(2, 100), mio(3, 60), mio(4, 30), { ...cliente, id: 5, vistoEn: hace(10) }], ahora, reglas), 21);
});

test("el aviso de la ventana de 24 h solo dice «pasaron más de 24 horas» cuando se sabe", async () => {
  const { mensajeDeVentanaCerrada, ventanaPorHora } = await import("./chat-tienda");
  const ahora = Date.parse("2026-12-23T19:30:00Z");
  const base = { conversacionId: 1, mediaUrl: null, mediaTipo: null, transcripcion: null, autor: null, tipo: "text", texto: "hola", estado: null };
  const cliente = (id: number, vistoEn: string | null, extra = {}) => ({ ...base, id, de: "cliente" as const, vistoEn, ...extra });
  assert.equal(ventanaPorHora([cliente(1, "2026-12-23T12:00:00Z")], ahora), "abierta");
  assert.equal(ventanaPorHora([cliente(1, "2026-12-21T12:00:00Z")], ahora), "cerrada");
  assert.equal(ventanaPorHora([cliente(1, "2026-12-23T12:00:00Z", { aprox: true })], ahora), "sin_hora");
  assert.equal(ventanaPorHora([cliente(1, null)], ahora), "sin_hora");
  assert.match(mensajeDeVentanaCerrada("cerrada"), /^Pasaron más de 24 horas/);
  assert.doesNotMatch(mensajeDeVentanaCerrada("sin_hora"), /^Pasaron más de 24 horas/);
  assert.match(mensajeDeVentanaCerrada("sin_hora"), /no se pudo comprobar/);
});

test("una plantilla viene como del bot aunque la mande una persona: se reconoce y, si iComfly trae su nombre, se lee", () => {
  assert.equal(esPlantilla({ tipo: "template" }), true);
  assert.equal(esPlantilla({ tipo: "Template" }), true);
  assert.equal(esPlantilla({ tipo: "text" }), false);
  const msgs = mensajesDeIcomfly({
    mensajes: [
      { id: 1, conversation_id: 9, content: "Hola, gracias por escribirnos", message_type: "template", sender_type: "bot", direction: "outbound", status: "read", sent_by_name: "Ana Pérez" },
      { id: 2, conversation_id: 9, content: "Hola", message_type: "text", sender_type: "bot", direction: "outbound", status: "read", sent_by_name: "Ana Pérez" },
      { id: 3, conversation_id: 9, content: "Hola, gracias por escribirnos", message_type: "template", sender_type: "bot", direction: "outbound", status: "read" },
    ],
  });
  // Solo la plantilla con nombre lo lleva: un texto del bot no es de una persona.
  assert.deepEqual(msgs[0].remitente, { nombre: "Ana Pérez", email: null });
  assert.equal(msgs[1].remitente, undefined);
  assert.equal(msgs[2].remitente, null);
});

test("el nombre que trae una plantilla pasa a ser su autor; el de un texto del bot, no", () => {
  const personas = [{ nombre: "Ana Pérez", email: "ana@ecomfive.com" }];
  const base = { id: 1, conversacionId: 9, estado: "read", mediaUrl: null, mediaTipo: null, transcripcion: null, vistoEn: null, autor: null, remitente: { nombre: "Ana Pérez", email: null } } as const;
  const [plantilla, texto] = conRemitentes([{ ...base, de: "bot", tipo: "template", texto: "a" }, { ...base, id: 2, de: "bot", tipo: "text", texto: "b" }], personas);
  assert.equal(plantilla.autor, "Ana Pérez");
  assert.equal(plantilla.autorDesde, "icomfly");
  assert.equal(texto.autor, null);
});
