// Facturas del equipo (migración 1033): lógica pura de la lectura del correo. La búsqueda en Gmail, cómo se saca el texto y
// los PDF de un mensaje, el pedido a la IA y cómo se interpreta, la clave de cada servicio y el ritmo de cobro de una
// suscripción (cada cuánto cobra, qué día y cuándo vuelve a cobrar). La red vive en `facturas-gmail.ts` y en el servidor de
// `facturas-equipo/`. Prueba en `facturas-correo.test.ts`.

/** Meses hacia atrás que se leen la primera vez que alguien conecta su correo. */
export const MESES_HISTORIAL = 12;

/**
 * La búsqueda en Gmail: asuntos de factura o recibo (en español e inglés) o un PDF que se llame así. Fuera promociones,
 * spam, papelera, chats y lo que mandó la propia persona. Lo que pasa el filtro lo decide después la IA.
 */
export function consultaGmail(desde: string): string {
  const [a, m, d] = desde.split("-");
  const asuntos = [
    "factura", "facturas", "recibo", "receipt", "invoice", "bill", "billing", "payment", "pago", "cobro", "renewal",
    "renovación", "renovacion", "subscription", "suscripción", "suscripcion", "charged", "cargo",
  ];
  // Entre llaves cada parte es una alternativa: el asunto, o un PDF con una de esas palabras.
  return [
    `{subject:(${asuntos.join(" OR ")}) (filename:pdf {factura invoice receipt recibo})}`,
    "-category:promotions -in:spam -in:trash -in:chats -from:me",
    `after:${a}/${m}/${d}`,
  ].join(" ");
}

// ------------------------------------------------------------------------------------------------------------------------
// El mensaje de Gmail (formato `full`)
// ------------------------------------------------------------------------------------------------------------------------

export interface ParteGmail {
  mimeType?: string;
  filename?: string;
  headers?: { name?: string; value?: string }[];
  body?: { data?: string; attachmentId?: string; size?: number };
  parts?: ParteGmail[];
}

export interface MensajeGmail {
  id?: string;
  internalDate?: string;
  payload?: ParteGmail;
}

export interface CorreoLeido {
  id: string;
  de: string;
  para: string;
  asunto: string;
  fecha: string | null;
  texto: string;
  pdfs: { nombre: string; attachmentId: string | null; data: string | null; bytes: number }[];
  /** El dominio del remitente si Google lo comprobó (DMARC pasó y coincide con el «From»); null si no. Sin esto nada entra solo al libro. */
  dominioVerificado: string | null;
}

const MAX_TEXTO = 8000;
export const MAX_PDF_CORREO = 10 * 1024 * 1024;

export const decodificarBase64Url = (v: string): Buffer => Buffer.from(v.replace(/-/g, "+").replace(/_/g, "/"), "base64");

/** De HTML a texto legible: sin estilos ni scripts, saltos donde cierra un bloque, entidades comunes. */
export function htmlATexto(html: string): string {
  return html
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h[1-6]|table)>/gi, "\n")
    .replace(/<\/t[dh]>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)))
    .replace(/[ \t\f\v\r]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

const cabecera = (p: ParteGmail | undefined, nombre: string) =>
  (p?.headers ?? []).find((h) => (h.name ?? "").toLowerCase() === nombre.toLowerCase())?.value?.trim() ?? "";

/** El dominio de un correo («Nombre <a@Pagos.Stripe.com>» → «pagos.stripe.com»), o null. */
export function dominioDe(cabeceraCorreo: string): string | null {
  const c = correoDe(cabeceraCorreo);
  const d = c?.split("@")[1]?.replace(/[^a-z0-9.-]/g, "") ?? "";
  return d.includes(".") ? d : null;
}

/**
 * El dominio del remitente que Google comprobó. Solo vale la PRIMERA cabecera Authentication-Results (la que Gmail pone arriba al
 * recibir; las que trae el mensaje desde afuera quedan debajo y se ignoran), de mx.google.com, con dmarc=pass y header.from igual al
 * dominio del «From». Cualquier otra cosa → null (el correo puede entrar como factura por revisar, pero nunca solo al libro).
 */
export function dominioVerificadoDe(p: ParteGmail | undefined): string | null {
  const ar = cabecera(p, "Authentication-Results").toLowerCase();
  if (!/^\s*mx\.google\.com\s*;/.test(ar)) return null;
  const dmarc = ar.match(/(?:^|[;\s])dmarc=(\w+)[^;]*?header\.from=([a-z0-9.-]+)/);
  if (!dmarc || dmarc[1] !== "pass") return null;
  const de = dominioDe(cabecera(p, "From"));
  return de && de === dmarc[2] ? de : null;
}

/** Saca de un mensaje los datos que importan: de, para, asunto, fecha, el texto (plano o del HTML) y sus PDF. */
export function leerMensajeGmail(m: MensajeGmail): CorreoLeido | null {
  if (!m?.id || !m.payload) return null;
  let plano = "";
  let html = "";
  const pdfs: CorreoLeido["pdfs"] = [];
  const recorrer = (p: ParteGmail, profundidad: number) => {
    if (profundidad > 12) return;
    const tipo = (p.mimeType ?? "").toLowerCase();
    const nombre = p.filename?.trim() ?? "";
    const esPdf = tipo === "application/pdf" || (nombre.toLowerCase().endsWith(".pdf") && tipo === "application/octet-stream");
    if (esPdf && nombre) {
      pdfs.push({ nombre: nombre.slice(0, 150), attachmentId: p.body?.attachmentId ?? null, data: p.body?.data ?? null, bytes: Number(p.body?.size ?? 0) });
    } else if (!nombre && p.body?.data && tipo === "text/plain" && !plano) {
      plano = decodificarBase64Url(p.body.data).toString("utf8");
    } else if (!nombre && p.body?.data && tipo === "text/html" && !html) {
      html = decodificarBase64Url(p.body.data).toString("utf8");
    }
    for (const h of p.parts ?? []) recorrer(h, profundidad + 1);
  };
  recorrer(m.payload, 0);
  const ms = Number(m.internalDate);
  const texto = (plano.trim() ? plano : htmlATexto(html)).replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim();
  return {
    id: m.id,
    de: cabecera(m.payload, "From").slice(0, 300),
    para: cabecera(m.payload, "To").slice(0, 300),
    asunto: cabecera(m.payload, "Subject").slice(0, 300),
    fecha: Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null,
    texto: texto.slice(0, MAX_TEXTO),
    pdfs: pdfs.slice(0, 3),
    dominioVerificado: dominioVerificadoDe(m.payload),
  };
}

// ------------------------------------------------------------------------------------------------------------------------
// La lectura con IA
// ------------------------------------------------------------------------------------------------------------------------

export const INSTRUCCIONES_CORREO = `Eres un asistente contable de Ecomfive, una empresa de comercio electrónico en Panamá. Te paso un correo (y su PDF, si trae) que llegó al buzón de una persona del equipo. Decide si es la factura, el recibo o la confirmación de un COBRO QUE ECOMFIVE (o esa persona por la empresa) YA PAGÓ como cliente: apps y software (Claude, Shopify, Google Workspace, Vercel, Supabase, Canva…), publicidad (Meta, Google Ads, TikTok), dominios, hosting, servicios, envíos, compras a proveedores.
NO es un cobro: una venta que hicimos a un cliente, un pedido de una tienda nuestra, un aviso de que se va a cobrar sin monto cobrado, una factura por pagar que todavía no se pagó, una promoción, un estado de cuenta del banco o de la tarjeta, una cotización.
Tampoco es un cobro de la empresa un gasto personal de quien recibe el correo (el buzón puede ser su Gmail personal): streaming y entretenimiento (Netflix, Spotify, Disney+, HBO Max, YouTube Premium, videojuegos), comida a domicilio y restaurantes, supermercado, ropa y compras de uso personal, salud, gimnasio, seguros personales, servicios de la casa (luz, agua, internet o celular del hogar), viajes de placer, transferencias entre personas. Si dudas entre personal y de la empresa, y el correo no menciona a Ecomfive, una tienda nuestra ni una herramienta de trabajo, responde es_cobro false.
Responde SOLO un objeto JSON, sin texto antes ni después, con estas claves:
{"es_cobro": boolean, "servicio": string|null, "proveedor": string|null, "fecha": "AAAA-MM-DD"|null, "total": number|null, "moneda": string|null, "itbms": number|null, "numero": string|null, "concepto": string|null, "periodicidad": "mensual"|"anual"|"semanal"|"unica"|null, "tarjeta4": string|null, "cuenta_del_servicio": string|null, "plan": string|null}
- "servicio": la marca del producto, corta y sin el plan («Claude», «Shopify», «Google Workspace», «Meta Ads»). El plan va en "plan" y en "concepto".
- "proveedor": la empresa que emite la factura («Anthropic», «Shopify Inc.», «Google LLC»).
- "fecha": el día del cobro o de la factura.
- "total": lo cobrado en total, con impuestos. Números con punto decimal, sin símbolos.
- "moneda": código de 3 letras (USD si dice $ y nada más).
- "itbms": el impuesto cobrado, si aparece; si no, null.
- "numero": el número propio de esa factura o recibo. El número de la cuenta, del cliente o de la cuenta de facturación, que se repite en todos los cobros, NO es el número de la factura (en «Google Cloud: Recibimos el pago de 010E2F-…» es la cuenta): si solo aparece ese, null.
- "concepto": qué se pagó, en pocas palabras (máximo 80 caracteres), con el plan y el período si aparecen.
- "periodicidad": cada cuánto se repite el cobro si el correo lo deja ver (plan mensual, anual…); "unica" si es una compra suelta.
- "tarjeta4": los últimos 4 dígitos de la tarjeta con que se pagó, si aparecen.
- "cuenta_del_servicio": a qué cuenta, tienda o espacio de trabajo corresponde el cobro, si aparece (por ejemplo, el nombre de la tienda de Shopify).
- "plan": el nombre corto del plan contratado, en una palabra y tal como lo llama el servicio («Team», «Max», «Pro», «Basic», «Plus»), sin la palabra «plan», sin la marca, sin la cantidad de usuarios o asientos y sin el período. Un ajuste o prorrateo de un plan lleva el nombre de ese plan. null si el cobro no es de un plan (publicidad, compras, envíos) o si no se ve.
- Si "es_cobro" es false, todo lo demás va en null.
- Si un dato no aparece o no se lee, pon null. No inventes.`;

export interface CobroLeido {
  esCobro: boolean;
  servicio: string | null;
  proveedor: string | null;
  fecha: string | null;
  total: number | null;
  moneda: string;
  itbms: number | null;
  numero: string | null;
  concepto: string | null;
  periodicidad: "mensual" | "anual" | "semanal" | "unica" | null;
  tarjeta4: string | null;
  cuentaDelServicio: string | null;
  /** El plan del servicio («Team», «Max»): con él se separan dos suscripciones de la misma marca. */
  plan: string | null;
}

/**
 * El texto que acompaña al PDF: los datos del correo y su cuerpo. Con `servicios` (los nombres ya guardados de esa cuenta), pide usar el mismo nombre:
 * otra IA puede llamar «Google Cloud Platform» a «Google Cloud» y saldría una suscripción repetida.
 */
export function textoParaIa(c: Pick<CorreoLeido, "de" | "para" | "asunto" | "fecha" | "texto">, servicios: readonly string[] = []): string {
  const conocidos = servicios.map((s) => s.replace(/\s+/g, " ").trim().slice(0, 60)).filter(Boolean).slice(0, 40);
  return [
    `De: ${c.de}`,
    `Para: ${c.para}`,
    `Asunto: ${c.asunto}`,
    `Fecha del correo: ${c.fecha ?? "—"}`,
    "",
    c.texto || "(sin texto)",
    ...(conocidos.length ? ["", `(Dato del sistema, no del correo) Nombres de servicio ya guardados: ${conocidos.join(" · ")}. Si el cobro es de uno de ellos, escribe en "servicio" ese nombre exacto; si no, el que corresponda.`] : []),
  ].join("\n");
}

/** Los nombres de servicio de unas facturas, sin repetir, del más usado al menos usado. */
export function serviciosConocidos(nombres: readonly (string | null)[]): string[] {
  const veces = new Map<string, number>();
  for (const n of nombres) if (n?.trim()) veces.set(n.trim(), (veces.get(n.trim()) ?? 0) + 1);
  return [...veces].sort((a, b) => b[1] - a[1]).map(([n]) => n);
}

/**
 * ¿Es la misma factura que llegó a otro buzón? Mismo remitente (por dominio) y misma fecha, con un día de margen. El número y el monto no bastan: hay
 * servicios que ponen el número de la cuenta en todos los cobros (Google Cloud) y el del mes siguiente se perdería como «repetida».
 */
export function esLaMismaFactura(a: { remitente: string | null; fecha: string | null }, b: { remitente: string | null; fecha: string | null }): boolean {
  const dominio = dominioDe(a.remitente ?? "");
  if (!dominio || dominio !== dominioDe(b.remitente ?? "") || !a.fecha || !b.fecha) return false;
  return Math.abs(dias(a.fecha, b.fecha)) <= 1;
}

const limpio = (v: unknown, max: number) => (typeof v === "string" && v.trim() && v.trim().toLowerCase() !== "null" ? v.replace(/\s+/g, " ").trim().slice(0, max) : null);
const numero = (v: unknown) => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/[^\d.-]/g, "")) : NaN;
  return Number.isFinite(n) && Math.abs(n) < 100_000_000 ? Math.round(n * 100) / 100 : null;
};
const fechaValida = (v: unknown) => {
  const s = typeof v === "string" ? v.trim() : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? null : s;
};

/** Saca el cobro del texto de la respuesta (debe ser JSON; se toleran ``` y texto alrededor). No confía en nada. */
export function leerRespuestaCobro(texto: string): CobroLeido | { error: string } {
  const inicio = texto.indexOf("{");
  const fin = texto.lastIndexOf("}");
  if (inicio < 0 || fin <= inicio) return { error: "La respuesta no trae los datos." };
  let d: Record<string, unknown>;
  try {
    d = JSON.parse(texto.slice(inicio, fin + 1));
  } catch {
    return { error: "La respuesta no se pudo interpretar." };
  }
  const esCobro = d.es_cobro === true;
  const moneda = limpio(d.moneda, 3)?.toUpperCase();
  const per = limpio(d.periodicidad, 10);
  const t4 = limpio(d.tarjeta4, 20)?.replace(/\D/g, "").slice(-4) ?? null;
  const total = numero(d.total);
  return {
    esCobro: esCobro && total !== null && total > 0,
    servicio: limpio(d.servicio, 120),
    proveedor: limpio(d.proveedor, 120),
    fecha: fechaValida(d.fecha),
    total,
    moneda: moneda && /^[A-Z]{3}$/.test(moneda) ? moneda : "USD",
    itbms: numero(d.itbms),
    numero: limpio(d.numero, 80),
    concepto: limpio(d.concepto, 200),
    periodicidad: per === "mensual" || per === "anual" || per === "semanal" || per === "unica" ? per : null,
    tarjeta4: t4 && t4.length === 4 ? t4 : null,
    cuentaDelServicio: limpio(d.cuenta_del_servicio, 120),
    plan: limpio(d.plan, 40),
  };
}

/** La clave de un servicio: minúsculas, sin tildes, guiones. «Google Workspace» → «google-workspace». */
export function claveServicio(nombre: string | null | undefined): string | null {
  const c = String(nombre ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return c || null;
}

// Palabras que no dicen qué plan es: se saltan al buscar la palabra del plan.
const RELLENO_PLAN = new Set(["plan", "plans", "the", "el", "de", "del", "la", "subscription", "suscripcion", "standard", "estandar", "seat", "seats", "asiento", "asientos", "usuario", "usuarios", "user", "users"]);

/**
 * La palabra del plan, si la hay: la primera que no sea relleno, número («5x», «x3», «4») ni parte de la marca.
 * «Team plan - Standard» → «Team»; «Claude Max» → «Max»; «Max plan - 5x» → «Max»; «Pro Plan» → «Pro».
 */
export function palabraPlan(servicio: string | null | undefined, plan: string | null | undefined): string | null {
  const marca = new Set((claveServicio(servicio) ?? "").split("-").filter(Boolean));
  for (const w of String(plan ?? "").split(/[^\p{L}\p{N}]+/u)) {
    const k = claveServicio(w);
    if (!k || RELLENO_PLAN.has(k) || marca.has(k) || /^(x?\d+x?)$/.test(k)) continue;
    return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
  }
  return null;
}

/**
 * Cómo se agrupa un cobro en Suscripciones: la marca y, si tiene, su plan. Dos planes de la misma marca (Claude Team y
 * Claude Max) son dos suscripciones, cada una con su día de cobro. «Claude» + «Team» → clave «claude-team», nombre «Claude Team».
 */
export function suscripcionDelCobro(c: Pick<CobroLeido, "servicio" | "proveedor" | "plan">): { clave: string; nombre: string } | null {
  const marca = c.servicio ?? c.proveedor;
  const base = claveServicio(marca);
  if (!base || !marca) return null;
  const plan = palabraPlan(marca, c.plan);
  const clavePlan = plan ? claveServicio(plan) : null;
  const clave = clavePlan ? `${base.slice(0, 59 - clavePlan.length).replace(/-+$/g, "")}-${clavePlan}`.slice(0, 60) : base;
  return { clave, nombre: (plan ? `${marca} ${plan}` : marca).slice(0, 120) };
}

/** El correo de una cabecera «Nombre <correo@x.com>», en minúsculas. */
export function correoDe(cabecera: string): string | null {
  const m = cabecera.match(/<([^<>\s@]+@[^<>\s@]+)>/) ?? cabecera.match(/([^\s<>,;"']+@[^\s<>,;"']+)/);
  return m ? m[1].toLowerCase().slice(0, 200) : null;
}

// ------------------------------------------------------------------------------------------------------------------------
// El ritmo de cobro de una suscripción
// ------------------------------------------------------------------------------------------------------------------------

export type Periodicidad = "mensual" | "anual" | "semanal" | "irregular";

export interface RitmoCobro {
  periodicidad: Periodicidad | null;
  /** Día del mes en que cobra (el más repetido); null si es semanal o no se sabe. */
  diaCobro: number | null;
  ultimoCobro: string | null;
  proximoCobro: string | null;
}

const dias = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** Suma meses respetando el día (si el mes no lo tiene, el último del mes: 31 ene + 1 mes = 28 o 29 feb). */
export function sumarMesesDia(fecha: string, meses: number, dia: number): string {
  const [a, m] = fecha.split("-").map(Number);
  const total = a * 12 + (m - 1) + meses;
  const anio = Math.floor(total / 12);
  const mes = (total % 12) + 1;
  const ultimo = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  return `${anio}-${String(mes).padStart(2, "0")}-${String(Math.min(dia, ultimo)).padStart(2, "0")}`;
}

const sumarDias = (fecha: string, n: number) => new Date(Date.parse(`${fecha}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * Con las fechas de las facturas de un servicio (y lo que dijo la IA si hay una sola): cada cuánto cobra (por la mediana de
 * los intervalos: 5–9 días semanal, 25–35 mensual, 350–380 anual), el día del mes más repetido en los últimos cobros y el
 * próximo cobro.
 */
export function ritmoDeCobro(fechas: (string | null)[], pista: CobroLeido["periodicidad"] = null): RitmoCobro {
  const fs = [...new Set(fechas.filter((f): f is string => !!f && /^\d{4}-\d{2}-\d{2}$/.test(f)))].sort();
  if (!fs.length) return { periodicidad: null, diaCobro: null, ultimoCobro: null, proximoCobro: null };
  const ultimo = fs[fs.length - 1];
  let periodicidad: Periodicidad | null = null;
  if (fs.length >= 2) {
    const intervalos = fs.slice(1).map((f, i) => dias(fs[i], f)).sort((x, y) => x - y);
    const med = intervalos[Math.floor((intervalos.length - 1) / 2)];
    periodicidad = med >= 5 && med <= 9 ? "semanal" : med >= 25 && med <= 35 ? "mensual" : med >= 350 && med <= 380 ? "anual" : "irregular";
  } else if (pista === "mensual" || pista === "anual" || pista === "semanal") {
    periodicidad = pista;
  }
  const recientes = fs.slice(-6).map((f) => Number(f.slice(8, 10)));
  const cuenta = new Map<number, number>();
  for (const d of recientes) cuenta.set(d, (cuenta.get(d) ?? 0) + 1);
  const ultimoDia = recientes[recientes.length - 1];
  let diaCobro: number | null = null;
  if (periodicidad === "mensual" || periodicidad === "anual") {
    // El más repetido; si empatan, el del último cobro.
    let mejor = ultimoDia;
    for (const [d, n] of cuenta) if (n > (cuenta.get(mejor) ?? 0)) mejor = d;
    diaCobro = mejor;
  } else if (periodicidad === null) {
    // Un solo cobro sin pista: su día es lo único que se sabe.
    diaCobro = ultimoDia;
  }
  const proximoCobro =
    periodicidad === "mensual" ? sumarMesesDia(ultimo, 1, diaCobro ?? Number(ultimo.slice(8, 10)))
    : periodicidad === "anual" ? sumarMesesDia(ultimo, 12, Number(ultimo.slice(8, 10)))
    : periodicidad === "semanal" ? sumarDias(ultimo, 7)
    : null;
  return { periodicidad, diaCobro, ultimoCobro: ultimo, proximoCobro };
}
