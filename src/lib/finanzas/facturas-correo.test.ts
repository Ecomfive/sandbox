import assert from "node:assert/strict";
import test from "node:test";
import {
  claveServicio,
  consultaGmail,
  correoDe,
  dominioDe,
  dominioVerificadoDe,
  htmlATexto,
  leerMensajeGmail,
  leerRespuestaCobro,
  palabraPlan,
  ritmoDeCobro,
  sumarMesesDia,
  suscripcionDelCobro,
  esLaMismaFactura,
  serviciosConocidos,
  textoParaIa,
} from "./facturas-correo";
import { firmarStateGmail, leerConfigGmail, leerTokensGmail, urlAutorizacionGmail, variablesGmailFaltantes, verificarStateGmail } from "./facturas-gmail-oauth";

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");
const PERSONA = "persona@ecomfive.io";

test("la búsqueda de Gmail pide facturas desde la fecha y deja fuera promociones y lo propio", () => {
  const q = consultaGmail("2025-12-16");
  assert.match(q, /after:2025\/12\/16/);
  assert.match(q, /subject:\(factura OR /);
  assert.match(q, /filename:pdf/);
  assert.match(q, /-category:promotions/);
  assert.match(q, /-from:me/);
});

test("un mensaje con texto, HTML y PDF anidados", () => {
  const m = leerMensajeGmail({
    id: "abc",
    internalDate: String(Date.UTC(2026, 11, 3, 15)),
    payload: {
      mimeType: "multipart/mixed",
      headers: [
        { name: "From", value: "Proveedor <recibos@proveedor.test>" },
        { name: "To", value: PERSONA },
        { name: "Subject", value: "Your receipt #2511-4432" },
      ],
      parts: [
        { mimeType: "multipart/alternative", parts: [{ mimeType: "text/html", body: { data: b64("<p>Amount paid <b>$150.00</b></p><style>x{}</style>") } }] },
        { mimeType: "application/pdf", filename: "Receipt-2511-4432.pdf", body: { attachmentId: "att1", size: 41000 } },
        { mimeType: "image/png", filename: "logo.png", body: { attachmentId: "att2", size: 300 } },
      ],
    },
  });
  assert.ok(m);
  assert.equal(m.asunto, "Your receipt #2511-4432");
  assert.equal(m.para, PERSONA);
  assert.equal(m.fecha, "2026-12-03T15:00:00.000Z");
  assert.equal(m.texto, "Amount paid $150.00");
  assert.deepEqual(m.pdfs, [{ nombre: "Receipt-2511-4432.pdf", attachmentId: "att1", data: null, bytes: 41000 }]);
  assert.equal(leerMensajeGmail({ id: "x" }), null);
});

test("HTML a texto: bloques en líneas y entidades", () => {
  assert.equal(htmlATexto("<div>Total&nbsp;&amp; ITBMS</div><div>$1&#44;20</div>"), "Total & ITBMS\n$1,20");
});

test("la respuesta de la IA se limpia y un cobro sin monto no cuenta", () => {
  const r = leerRespuestaCobro('```json\n{"es_cobro": true, "servicio": "Claude", "proveedor": "Anthropic", "fecha": "2026-12-03", "total": "$150.00", "moneda": "usd", "itbms": null, "numero": "2511-4432", "concepto": "Plan Team", "periodicidad": "mensual", "tarjeta4": "•••• 4821", "cuenta_del_servicio": null}\n```');
  assert.ok(!("error" in r));
  assert.equal(r.esCobro, true);
  assert.equal(r.total, 150);
  assert.equal(r.moneda, "USD");
  assert.equal(r.tarjeta4, "4821");
  assert.equal(r.periodicidad, "mensual");
  const sinMonto = leerRespuestaCobro('{"es_cobro": true, "servicio": "X", "total": null}');
  assert.ok(!("error" in sinMonto) && sinMonto.esCobro === false);
  assert.ok("error" in leerRespuestaCobro("no sé"));
  const fechaMala = leerRespuestaCobro('{"es_cobro": true, "total": 5, "fecha": "2026-02-30"}');
  assert.ok(!("error" in fechaMala) && fechaMala.fecha === null);
});

test("clave del servicio y correo de la cabecera", () => {
  assert.equal(claveServicio("Google Workspace"), "google-workspace");
  assert.equal(claveServicio("  Suscripción Ñandú!! "), "suscripcion-nandu");
  assert.equal(claveServicio(""), null);
  assert.equal(correoDe("Proveedor <Recibos@Proveedor.test>"), "recibos@proveedor.test");
  assert.equal(correoDe(PERSONA), PERSONA);
});

test("ritmo de cobro: mensual con su día más repetido y el próximo cobro", () => {
  const r = ritmoDeCobro(["2026-09-03", "2026-10-03", "2026-11-04", "2026-12-03"]);
  assert.deepEqual(r, { periodicidad: "mensual", diaCobro: 3, ultimoCobro: "2026-12-03", proximoCobro: "2027-01-03" });
});

test("ritmo de cobro: anual, semanal, irregular y una sola factura", () => {
  assert.equal(ritmoDeCobro(["2025-03-15", "2026-03-15"]).proximoCobro, "2027-03-15");
  assert.deepEqual(ritmoDeCobro(["2026-12-01", "2026-12-08", "2026-12-15"]), { periodicidad: "semanal", diaCobro: null, ultimoCobro: "2026-12-15", proximoCobro: "2026-12-22" });
  assert.equal(ritmoDeCobro(["2026-01-10", "2026-04-02", "2026-04-20"]).periodicidad, "irregular");
  assert.deepEqual(ritmoDeCobro(["2026-12-09"]), { periodicidad: null, diaCobro: 9, ultimoCobro: "2026-12-09", proximoCobro: null });
  assert.equal(ritmoDeCobro(["2026-12-09"], "mensual").proximoCobro, "2027-01-09");
  assert.equal(ritmoDeCobro([null]).periodicidad, null);
});

test("sumar meses respeta el último día del mes", () => {
  assert.equal(sumarMesesDia("2027-01-31", 1, 31), "2027-02-28");
  assert.equal(sumarMesesDia("2026-12-15", 1, 15), "2027-01-15");
});

const CLAVE = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const ENV = { GMAIL_CLIENT_ID: "id", GMAIL_CLIENT_SECRET: "s", GMAIL_REDIRECT_URI: "https://x.app/api/facturas/gmail/retorno", FACTURAS_TOKEN_KEY: CLAVE };

test("configuración de Gmail: avisa lo que falta sin mostrar valores", () => {
  assert.deepEqual(variablesGmailFaltantes({}), ["GMAIL_CLIENT_ID", "GMAIL_CLIENT_SECRET", "GMAIL_REDIRECT_URI", "FACTURAS_TOKEN_KEY"]);
  assert.deepEqual(variablesGmailFaltantes({ ...ENV, GMAIL_REDIRECT_URI: "http://otro.com/x" }), ["GMAIL_REDIRECT_URI (https)"]);
  assert.ok(leerConfigGmail(ENV));
});

test("state de Gmail: firma, vencimiento, persona y navegador", () => {
  const cfg = leerConfigGmail(ENV)!;
  const s = firmarStateGmail({ usuarioId: "u1", nonce: "n1", vence: 2000 }, cfg.clave);
  assert.deepEqual(verificarStateGmail(s, { usuarioId: "u1", nonceCookie: "n1", ahora: 1000 }, cfg.clave), { ok: true });
  assert.equal(verificarStateGmail(s, { usuarioId: "u2", nonceCookie: "n1", ahora: 1000 }, cfg.clave).ok, false);
  assert.equal(verificarStateGmail(s, { usuarioId: "u1", nonceCookie: "otro", ahora: 1000 }, cfg.clave).ok, false);
  assert.equal(verificarStateGmail(s, { usuarioId: "u1", nonceCookie: "n1", ahora: 3000 }, cfg.clave).ok, false);
  assert.equal(verificarStateGmail(`${s}x`, { usuarioId: "u1", nonceCookie: "n1", ahora: 1000 }, cfg.clave).ok, false);
});

test("la pantalla de Google pide solo leer el correo y el refresh token", () => {
  const u = new URL(urlAutorizacionGmail({ clientId: "id", redirectUri: ENV.GMAIL_REDIRECT_URI }, "st", PERSONA));
  assert.equal(u.searchParams.get("scope"), "https://www.googleapis.com/auth/gmail.readonly");
  assert.equal(u.searchParams.get("access_type"), "offline");
  // Siempre pide elegir la cuenta: también un Gmail de trabajo que no es de @ecomfive.io (app Externa, 16 dic 2026).
  assert.equal(u.searchParams.get("prompt"), "consent select_account");
  assert.equal(u.searchParams.get("login_hint"), PERSONA);
  assert.equal(u.searchParams.get("hd"), null);
  assert.equal(new URL(urlAutorizacionGmail({ clientId: "id", redirectUri: ENV.GMAIL_REDIRECT_URI }, "st", "x@otro.test")).searchParams.get("login_hint"), "x@otro.test");
  assert.equal(new URL(urlAutorizacionGmail({ clientId: "id", redirectUri: ENV.GMAIL_REDIRECT_URI }, "st", "no es correo")).searchParams.get("login_hint"), null);
  // «Agregar otro correo»: sin cuenta sugerida (y sigue pidiendo el permiso para el refresh token).
  const otro = new URL(urlAutorizacionGmail({ clientId: "id", redirectUri: ENV.GMAIL_REDIRECT_URI }, "st", null));
  assert.equal(otro.searchParams.get("login_hint"), null);
  assert.equal(otro.searchParams.get("prompt"), "consent select_account");
});

test("tokens de Google", () => {
  const t = leerTokensGmail({ access_token: "a", expires_in: 3599, refresh_token: "r", scope: "https://www.googleapis.com/auth/gmail.readonly" }, 0);
  assert.equal(t?.refreshToken, "r");
  assert.equal(t?.accessExpira, new Date(3599 * 1000).toISOString());
  assert.equal(leerTokensGmail({ access_token: "a", expires_in: 10 }, 0)?.refreshToken, null);
  assert.equal(leerTokensGmail({ expires_in: 10 }, 0), null);
});

test("el plan sale de la respuesta y separa dos suscripciones de la misma marca", () => {
  const r = leerRespuestaCobro('{"es_cobro": true, "servicio": "Claude", "total": 100, "plan": "Team"}');
  assert.ok(!("error" in r));
  assert.equal(r.plan, "Team");
  const sinPlan = leerRespuestaCobro('{"es_cobro": true, "servicio": "Meta Ads", "total": 40, "plan": null}');
  assert.ok(!("error" in sinPlan));
  assert.equal(sinPlan.plan, null);

  assert.deepEqual(suscripcionDelCobro({ servicio: "Claude", proveedor: "Anthropic", plan: "Team" }), { clave: "claude-team", nombre: "Claude Team" });
  assert.deepEqual(suscripcionDelCobro({ servicio: "Claude", proveedor: "Anthropic", plan: "Claude Max" }), { clave: "claude-max", nombre: "Claude Max" });
  assert.deepEqual(suscripcionDelCobro({ servicio: "Meta Ads", proveedor: "Meta", plan: null }), { clave: "meta-ads", nombre: "Meta Ads" });
  assert.deepEqual(suscripcionDelCobro({ servicio: null, proveedor: "Supabase Pte. Ltd.", plan: "Pro" }), { clave: "supabase-pte-ltd-pro", nombre: "Supabase Pte. Ltd. Pro" });
  assert.equal(suscripcionDelCobro({ servicio: null, proveedor: null, plan: "Pro" }), null);
});

test("la palabra del plan salta relleno, números y la marca", () => {
  assert.equal(palabraPlan("Claude", "Team plan - Standard"), "Team");
  assert.equal(palabraPlan("Claude", "Max plan - 5x"), "Max");
  assert.equal(palabraPlan("Claude", "Claude MAX"), "Max");
  assert.equal(palabraPlan("Supabase", "Pro Plan"), "Pro");
  assert.equal(palabraPlan("Vercel", "Plan Pro"), "Pro");
  assert.equal(palabraPlan("Google Workspace", "Business Starter"), "Business");
  assert.equal(palabraPlan("Claude", "Standard x3 usuarios"), null);
  assert.equal(palabraPlan("Claude", null), null);
  // Una clave larga no pasa de 60 caracteres ni pierde el plan.
  const larga = suscripcionDelCobro({ servicio: "Servicio con un nombre larguísimo que no cabe entero en la clave", proveedor: null, plan: "Premium" });
  assert.ok(larga && larga.clave.length <= 60 && larga.clave.endsWith("-premium") && /^[a-z0-9-]+$/.test(larga.clave));
});

test("dominioVerificadoDe: solo la primera Authentication-Results de Gmail, con DMARC aprobado y el mismo dominio del From", () => {
  const parte = (...headers: [string, string][]) => ({ headers: headers.map(([name, value]) => ({ name, value })) });
  const BIEN = "mx.google.com;\r\n       dkim=pass header.i=@mail.anthropic.com;\r\n       spf=pass smtp.mailfrom=mail.anthropic.com;\r\n       dmarc=pass (p=REJECT sp=REJECT dis=NONE) header.from=mail.anthropic.com";
  assert.equal(dominioVerificadoDe(parte(["Authentication-Results", BIEN], ["From", "Anthropic <invoice@mail.anthropic.com>"])), "mail.anthropic.com");
  // DMARC que falla, From de otro dominio o sin cabecera: nada.
  assert.equal(dominioVerificadoDe(parte(["Authentication-Results", BIEN.replace("dmarc=pass", "dmarc=fail")], ["From", "invoice@mail.anthropic.com"])), null);
  assert.equal(dominioVerificadoDe(parte(["Authentication-Results", BIEN], ["From", "Anthropic <invoice@anthropic-billing.test>"])), null);
  assert.equal(dominioVerificadoDe(parte(["From", "invoice@mail.anthropic.com"])), null);
  // Una cabecera falsa que trae el propio correo queda debajo de la de Gmail: vale solo la primera.
  const falsa = "mx.google.com; dmarc=pass header.from=mail.anthropic.com";
  assert.equal(dominioVerificadoDe(parte(["Authentication-Results", "mx.google.com; dmarc=fail header.from=mail.anthropic.com"], ["Authentication-Results", falsa], ["From", "invoice@mail.anthropic.com"])), null);
  // De otro servidor que no es Gmail: nada.
  assert.equal(dominioVerificadoDe(parte(["Authentication-Results", "spoof.test; dmarc=pass header.from=mail.anthropic.com"], ["From", "invoice@mail.anthropic.com"])), null);
});

test("dominioDe: el dominio del correo en minúsculas", () => {
  assert.equal(dominioDe("Stripe <Receipts@Stripe.COM>"), "stripe.com");
  assert.equal(dominioDe("sin correo"), null);
});

test("el mismo número y monto otro día es otro cobro, no una repetida", () => {
  const google = "Google Payments <payments-noreply@google.com>";
  const pago = (fecha: string | null, remitente: string | null = google) => ({ remitente, fecha });
  // Google Cloud pone el número de la cuenta en todos sus pagos de 100 dólares.
  assert.equal(esLaMismaFactura(pago("2026-12-28"), pago("2027-01-09")), false);
  assert.equal(esLaMismaFactura(pago("2026-11-23"), pago("2026-11-25")), false);
  // La copia que le llegó a otra persona: la misma fecha, o un día de diferencia por la hora.
  assert.equal(esLaMismaFactura(pago("2026-12-28"), pago("2026-12-28", "otro <X@google.com>")), true);
  assert.equal(esLaMismaFactura(pago("2026-12-31"), pago("2027-01-01")), true);
  // Otro remitente, o sin fecha o remitente: ante la duda se guarda y se revisa.
  assert.equal(esLaMismaFactura(pago("2026-12-28"), pago("2026-12-28", "x@g00gle.com")), false);
  assert.equal(esLaMismaFactura(pago(null), pago(null)), false);
  assert.equal(esLaMismaFactura(pago("2026-12-28", null), pago("2026-12-28", null)), false);
});

test("la IA recibe los nombres de servicio ya guardados, del más usado al menos, y sin ellos el texto no cambia", () => {
  assert.deepEqual(serviciosConocidos(["Shopify", "Google Cloud", null, "Google Cloud ", ""]), ["Google Cloud", "Shopify"]);
  const correo = { de: "a@b.co", para: "c@d.co", asunto: "Pago", fecha: null, texto: "hola" };
  assert.match(textoParaIa(correo, ["Google Cloud", "Shopify"]), /hola\n\n\(Dato del sistema.*Google Cloud · Shopify\./);
  assert.ok(textoParaIa(correo).endsWith("hola"));
});
