// Prueba de la puerta del webhook de 360dialog (auditoría de seguridad, 7 dic 2026).
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  claveWebhookParaVariable,
  clavesPropias360,
  estadoClavesWebhook360,
  filtrarAviso360,
  numeroAceptado360,
  numeroDeCuentaAceptado360,
  numeroPrincipal360,
  puerta360,
  veredictoNumero360,
  type Contexto360,
} from "./webhook-360";

const LARGA_MX = "m".repeat(40);
const LARGA_VE = "v".repeat(40);
const COMPARTIDA = "compartida-de-16-o-mas";

const ENV = {
  D360_WEBHOOK_CLAVE: COMPARTIDA,
  D360_API_KEY: "k-principal",
  D360_API_KEY_584220350576: "k-ve",
  D360_API_KEY_525540921878: "k-mx",
  // La propia de México, nombrada con el «1» de WhatsApp: tiene que valer igual para el número guardado sin él.
  D360_WEBHOOK_CLAVE_5215540921878: LARGA_MX,
  // Corta: no se usa.
  D360_WEBHOOK_CLAVE_584220350576: "corta",
};

const ctx = (extra: Partial<Contexto360> = {}): Contexto360 => ({
  registrados: [
    { phoneNumberId: "id-pa", numero: "+50761234567" },
    { phoneNumberId: "id-mx", numero: "+525540921878" },
    { phoneNumberId: "id-ve", numero: "+584220350576" },
  ],
  previstos: ["50769998888"],
  conClaveApi: ["584220350576", "525540921878", "50760001111"],
  propias: clavesPropias360(ENV),
  sandbox: false,
  ...extra,
});

test("la puerta: palabra propia de un número, la compartida o ninguna", () => {
  assert.deepEqual(puerta360(LARGA_MX, ENV), { tipo: "propia", digitos: "5215540921878" });
  assert.deepEqual(puerta360(COMPARTIDA, ENV), { tipo: "compartida" });
  assert.equal(puerta360("corta", ENV), null);
  assert.equal(puerta360("otra-cosa", ENV), null);
  assert.equal(puerta360("", ENV), null);
  assert.equal(puerta360(COMPARTIDA, {}), null);
  // Una propia larga de otro número.
  assert.deepEqual(puerta360(LARGA_VE, { ...ENV, D360_WEBHOOK_CLAVE_584220350576: LARGA_VE }), { tipo: "propia", digitos: "584220350576" });
});

test("cada número entra solo por su puerta", () => {
  const propiaMx = puerta360(LARGA_MX, ENV)!;
  const compartida = puerta360(COMPARTIDA, ENV)!;
  // México tiene su palabra: por la compartida ya no entra; por la suya sí.
  assert.equal(numeroAceptado360(compartida, "id-mx", null, ctx()), false);
  assert.equal(numeroAceptado360(propiaMx, "id-mx", "5215540921878", ctx()), true);
  // Por la de México no entra otro número de la empresa, aunque el cuerpo diga que es México.
  assert.equal(numeroAceptado360(propiaMx, "id-pa", "+525540921878", ctx()), false);
  // Panamá y Venezuela (con palabra corta, que no cuenta) siguen por la compartida.
  assert.equal(numeroAceptado360(compartida, "id-pa", null, ctx()), true);
  assert.equal(numeroAceptado360(compartida, "id-ve", null, ctx()), true);
});

test("solo números de la empresa: registrados, o nuevos anunciados que no repiten uno existente", () => {
  const compartida = puerta360(COMPARTIDA, ENV)!;
  // Un número desconocido no se crea.
  assert.equal(numeroAceptado360(compartida, "id-falso", "+15550783881", ctx()), false);
  assert.equal(numeroAceptado360(compartida, "id-falso", null, ctx()), false);
  // Nuevo y previsto, o con su clave de 360dialog: entra.
  assert.equal(numeroAceptado360(compartida, "id-nuevo", "+507 6999-8888", ctx()), true);
  assert.equal(numeroAceptado360(compartida, "id-nuevo", "50760001111", ctx()), true);
  // Un id nuevo que dice ser un número ya registrado: no entra (sería un duplicado falso).
  assert.equal(numeroAceptado360(compartida, "id-otro", "+50761234567", ctx({ previstos: ["50761234567"] })), false);
  // Sin número de la empresa: solo el sandbox y por la compartida.
  assert.equal(numeroAceptado360(compartida, null, null, ctx()), false);
  assert.equal(numeroAceptado360(compartida, "360dialog", null, ctx()), false);
  assert.equal(numeroAceptado360(compartida, null, null, ctx({ sandbox: true })), true);
  assert.equal(numeroAceptado360(puerta360(LARGA_MX, ENV)!, null, null, ctx({ sandbox: true })), false);
});

test("el límite de un número solo se acepta de un número registrado de esta puerta", () => {
  const compartida = puerta360(COMPARTIDA, ENV)!;
  assert.equal(numeroDeCuentaAceptado360(compartida, "+50761234567", ctx()), true);
  assert.equal(numeroDeCuentaAceptado360(compartida, "5215540921878", ctx()), false);
  assert.equal(numeroDeCuentaAceptado360(puerta360(LARGA_MX, ENV)!, "5215540921878", ctx()), true);
  assert.equal(numeroDeCuentaAceptado360(compartida, "+19999999999", ctx()), false);
});

test("el aviso se filtra: lo de otros números se descarta, lo de la cuenta se queda", () => {
  const compartida = puerta360(COMPARTIDA, ENV)!;
  const mensajes = (id: string | null, numero: string | null) => ({
    field: "messages",
    value: { messaging_product: "whatsapp", ...(id ? { metadata: { phone_number_id: id, display_phone_number: numero } } : {}), messages: [{ id: "wamid.1", from: "50760000000" }] },
  });
  const aviso = {
    object: "whatsapp_business_account",
    entry: [
      { id: "waba", changes: [mensajes("id-pa", "50761234567"), mensajes("id-mx", "5215540921878"), mensajes(null, null)] },
      { id: "waba", changes: [{ field: "message_template_status_update", value: { event: "APPROVED", message_template_name: "hola" } }] },
      { id: "waba", changes: [{ field: "history", value: { metadata: { phone_number_id: "id-falso", display_phone_number: "15550000000" }, history: [] } }] },
      { id: "waba", changes: [{ field: "phone_number_quality_update", value: { display_phone_number: "5215540921878", event: "UPGRADE" } }] },
    ],
  };
  const r = filtrarAviso360(aviso, compartida, ctx());
  assert.equal(r.descartados, 4);
  // México (mensajes y límite) es de la empresa pero tiene su propia dirección: la ruta responde con error para que 360dialog reintente.
  assert.equal(r.otraPuerta, 2);
  const filtrado = r.aviso as typeof aviso;
  assert.equal(filtrado.object, "whatsapp_business_account");
  assert.equal(filtrado.entry.length, 2);
  assert.deepEqual(filtrado.entry[0].changes, [mensajes("id-pa", "50761234567")]);
  assert.equal(filtrado.entry[1].changes[0].field, "message_template_status_update");

  // Por la propia de México solo queda lo de México (y lo de la cuenta).
  const mx = filtrarAviso360(aviso, puerta360(LARGA_MX, ENV)!, ctx());
  const campos = (mx.aviso as typeof aviso).entry.flatMap((e) => e.changes.map((c) => c.field));
  assert.deepEqual(campos, ["messages", "message_template_status_update", "phone_number_quality_update"]);

  // Nada que descartar: el mismo aviso.
  const limpio = { object: "whatsapp_business_account", entry: [{ id: "w", changes: [mensajes("id-pa", "50761234567")] }] };
  assert.equal(filtrarAviso360(limpio, compartida, ctx()).aviso, limpio);
  assert.deepEqual(filtrarAviso360("no es un aviso", compartida, ctx()), { aviso: "no es un aviso", descartados: 0, otraPuerta: 0 });
  // Solo números que no son de la empresa: se descartan sin pedir reintento.
  const ajeno = { object: "whatsapp_business_account", entry: [{ id: "w", changes: [mensajes("id-falso", "15550000000")] }] };
  const rAjeno = filtrarAviso360(ajeno, compartida, ctx());
  assert.equal(rAjeno.descartados, 1);
  assert.equal(rAjeno.otraPuerta, 0);
});

test("con qué palabra se registra cada número y qué queda pendiente", () => {
  assert.deepEqual(claveWebhookParaVariable("D360_API_KEY_525540921878", ENV), { clave: LARGA_MX, propia: true });
  assert.deepEqual(claveWebhookParaVariable("D360_API_KEY_584220350576", ENV), { clave: COMPARTIDA, propia: false });
  assert.deepEqual(claveWebhookParaVariable("D360_API_KEY", ENV), { clave: COMPARTIDA, propia: false });
  assert.equal(claveWebhookParaVariable("D360_API_KEY", { D360_WEBHOOK_CLAVE: "corta" }), null);
  assert.deepEqual(estadoClavesWebhook360(ENV), [
    { nombre: "D360_WEBHOOK_CLAVE_5215540921878", estado: "propio" },
    { nombre: "D360_WEBHOOK_CLAVE_584220350576", estado: "corto" },
  ]);
  assert.deepEqual(estadoClavesWebhook360({ D360_API_KEY_50760001111: "k" }), [{ nombre: "D360_WEBHOOK_CLAVE_50760001111", estado: "falta" }]);
});

test("número de la empresa por la dirección equivocada: «otraPuerta»; número ajeno: «no» (revisión de la auditoría, 7 dic 2026)", () => {
  const compartida = puerta360(COMPARTIDA, ENV)!;
  const propiaMx = puerta360(LARGA_MX, ENV)!;
  // México ya tiene su palabra pero 360dialog sigue mandando a la compartida.
  assert.equal(veredictoNumero360(compartida, "id-mx", null, ctx()), "otraPuerta");
  // Panamá por la dirección de México.
  assert.equal(veredictoNumero360(propiaMx, "id-pa", null, ctx()), "otraPuerta");
  // Un número nuevo anunciado con su palabra propia que llega por la compartida.
  const conPropiaNueva = ctx({ propias: clavesPropias360({ ...ENV, D360_WEBHOOK_CLAVE_50760001111: "n".repeat(40) }) });
  assert.equal(veredictoNumero360(compartida, "id-nuevo", "50760001111", conPropiaNueva), "otraPuerta");
  // Ajenos: desconocido, o un id nuevo que copia los dígitos de uno registrado.
  assert.equal(veredictoNumero360(compartida, "id-falso", "+15550783881", ctx()), "no");
  assert.equal(veredictoNumero360(propiaMx, "id-otro", "+525540921878", ctx({ previstos: ["525540921878"] })), "no");
  assert.equal(veredictoNumero360(compartida, "id-pa", null, ctx()), "si");
});

test("un número registrado con su phone_number_id como número (migración 0314) se reconoce por su id", () => {
  const ID = "123456789012345";
  const PROPIA_ID = "i".repeat(40);
  const env = { ...ENV, [`D360_WEBHOOK_CLAVE_${ID}`]: PROPIA_ID };
  const base = ctx({ registrados: [...ctx().registrados, { phoneNumberId: ID, numero: ID }], propias: clavesPropias360(env) });
  const propiaId = puerta360(PROPIA_ID, env)!;
  assert.deepEqual(propiaId, { tipo: "propia", digitos: ID });
  // Por su palabra (nombrada con su id) entra; por la compartida ya no (tiene la suya).
  assert.equal(veredictoNumero360(propiaId, ID, "50765554444", base), "si");
  assert.equal(veredictoNumero360(compartida360(), ID, null, base), "otraPuerta");
  // Por la de su id no entra otro número.
  assert.equal(veredictoNumero360(propiaId, "id-pa", null, base), "otraPuerta");
  // Sin palabra propia, sigue por la compartida.
  const sinPropia = ctx({ registrados: [...ctx().registrados, { phoneNumberId: ID, numero: ID }] });
  assert.equal(veredictoNumero360(compartida360(), ID, null, sinPropia), "si");
  // Un número con su número real también entra por una palabra nombrada con su id.
  const PAID = "998877665544332";
  const envPa = { ...ENV, [`D360_WEBHOOK_CLAVE_${PAID}`]: PROPIA_ID };
  const conIdPa = ctx({ registrados: [{ phoneNumberId: PAID, numero: "+50761234567" }], propias: clavesPropias360(envPa) });
  assert.equal(veredictoNumero360(puerta360(PROPIA_ID, envPa)!, PAID, null, conIdPa), "si");
  assert.equal(veredictoNumero360(compartida360(), PAID, null, conIdPa), "otraPuerta");
});

test("el número principal se puede anunciar con D360_NUMERO", () => {
  assert.deepEqual(numeroPrincipal360({ D360_NUMERO: "+507 6111-2222" }), ["50761112222"]);
  assert.deepEqual(numeroPrincipal360({ D360_NUMERO: "" }), []);
  assert.deepEqual(numeroPrincipal360({}), []);
  assert.deepEqual(numeroPrincipal360({ D360_NUMERO: "123" }), []);
  const compartida = compartida360();
  const sinAnunciar = ctx();
  assert.equal(numeroAceptado360(compartida, "id-principal", "50761112222", sinAnunciar), false);
  const anunciado = ctx({ previstos: [...sinAnunciar.previstos, ...numeroPrincipal360({ D360_NUMERO: "50761112222" })] });
  assert.equal(numeroAceptado360(compartida, "id-principal", "50761112222", anunciado), true);
});

function compartida360() {
  return puerta360(COMPARTIDA, ENV)!;
}
