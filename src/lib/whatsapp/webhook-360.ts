// La puerta del webhook de 360dialog y a qué números de la empresa puede escribir cada aviso (auditoría de seguridad, 7 dic 2026).
// 360dialog no firma los avisos: la única prueba de que vienen de 360dialog es la palabra secreta de la dirección
// (`/api/whatsapp/360dialog/<clave>`). Antes una sola palabra (`D360_WEBHOOK_CLAVE`) servía para todos los números y el número de la
// empresa se tomaba del cuerpo sin más: quien conociera la dirección podía meter mensajes en el chat de cualquier número, o crear números.
// Ahora:
//   - cada número puede tener su propia palabra, `D360_WEBHOOK_CLAVE_<dígitos del número>` (como `D360_API_KEY_<dígitos>`; de 32 caracteres
//     o más). Si la tiene, sus avisos solo entran por SU dirección, y por esa dirección solo entra ese número;
//   - la palabra compartida (`D360_WEBHOOK_CLAVE`) sigue sirviendo, pero solo para los números que todavía no tienen la suya (así nada se
//     rompe hoy; Estado del sistema › Secretos propios los muestra como pendientes);
//   - el número del aviso tiene que ser uno de la empresa: ya está en `whatsapp_numeros`, o es nuevo pero está previsto
//     (`whatsapp_numeros_previstos`) o tiene su clave de 360dialog (`D360_API_KEY_<dígitos>`). Lo demás se descarta.
// Los avisos de la cuenta (plantillas aprobadas o rechazadas, restricciones) no traen número: siguen entrando con cualquiera de las palabras.
// Revisión de la auditoría (7 dic 2026): lo de un número de la empresa que llega por la dirección que no es la suya (por ejemplo, ya tiene su
// palabra propia pero 360dialog sigue mandando a la compartida) no se pierde callado: la ruta responde con error para que 360dialog lo reintente
// (`otraPuerta`). Un número cuyo `numero` guardado es su phone_number_id (la migración 0314 guarda ese id cuando falta el número) también se
// reconoce por su id, y el número principal se puede anunciar con `D360_NUMERO`.
// 360dialog no documenta ninguna cabecera de firma para estos avisos (revisado en el código y su documentación el 7 dic 2026).
// Sin base ni red, con prueba (`webhook-360.test.ts`).

import { createHash, timingSafeEqual } from "node:crypto";
import { LARGO_MINIMO_SECRETO } from "@/lib/seguridad/secretos-propios";
import { NUMERO_360_SIN_ID, variantesNumero } from "./proveedor";

type Env = Record<string, string | undefined>;
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const texto = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const soloDigitos = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "");

/** La palabra propia de un número debe ser larga (32 caracteres o más, `openssl rand -hex 32`); una más corta no se usa. */
export const LARGO_MINIMO_CLAVE_PROPIA_360 = LARGO_MINIMO_SECRETO;

// Hasta 20 dígitos: la palabra propia también puede ir con el phone_number_id del número (los registrados sin su número, migración 0314).
const VARIABLE_PROPIA = /^D360_WEBHOOK_CLAVE_(\d{7,20})$/;
const VARIABLE_API = /^D360_API_KEY_(\d{7,15})$/;

/** El nombre de la variable con la palabra propia del webhook de un número: «D360_WEBHOOK_CLAVE_584220350576». */
export const variableClaveWebhook360 = (numero: string) => `D360_WEBHOOK_CLAVE_${soloDigitos(numero)}`;

/** Las palabras propias configuradas (dígitos del número → palabra). Las cortas no cuentan. */
export function clavesPropias360(env: Env = process.env): Map<string, string> {
  const r = new Map<string, string>();
  for (const v of Object.keys(env).sort()) {
    const m = VARIABLE_PROPIA.exec(v);
    const clave = (env[v] ?? "").trim();
    if (m && clave.length >= LARGO_MINIMO_CLAVE_PROPIA_360) r.set(m[1], clave);
  }
  return r;
}

/** Las variables `D360_WEBHOOK_CLAVE_<n>` puestas pero cortas (no se usan), para avisarlo. */
export function clavesPropiasCortas360(env: Env = process.env): string[] {
  return Object.keys(env)
    .filter((v) => VARIABLE_PROPIA.test(v) && (env[v] ?? "").trim() && (env[v] ?? "").trim().length < LARGO_MINIMO_CLAVE_PROPIA_360)
    .sort();
}

/** El número principal anunciado en `D360_NUMERO` (solo sus dígitos), para que entre aunque no esté en `whatsapp_numeros_previstos`. */
export function numeroPrincipal360(env: Env = process.env): string[] {
  const d = soloDigitos(env.D360_NUMERO);
  return d.length >= 7 && d.length <= 15 ? [d] : [];
}

/** Los dígitos de los números con clave de 360dialog propia (`D360_API_KEY_<dígitos>`). */
export function numerosConClaveApi360(env: Env = process.env): string[] {
  return Object.keys(env)
    .map((v) => VARIABLE_API.exec(v))
    .filter((m): m is RegExpExecArray => !!m && !!env[m[0]]?.trim())
    .map((m) => m[1])
    .sort();
}

/** La palabra propia de un número (con o sin el «1» de un celular de México), o null si no tiene. */
export function clavePropiaDeNumero(numero: string | null | undefined, propias: Map<string, string>): { digitos: string; clave: string } | null {
  if (!soloDigitos(numero)) return null;
  for (const d of variantesNumero(numero!)) {
    const clave = propias.get(d);
    if (clave) return { digitos: d, clave };
  }
  return null;
}

/**
 * La palabra con la que se registra el webhook de una clave de 360dialog (`D360_API_KEY` o `D360_API_KEY_<dígitos>`): la propia del número
 * si tiene, si no la compartida (null si falta o tiene menos de 16 caracteres, como pide «Conectar el webhook de 360dialog»).
 */
export function claveWebhookParaVariable(variable: string, env: Env = process.env): { clave: string; propia: boolean } | null {
  const m = VARIABLE_API.exec(variable);
  const propia = m ? clavePropiaDeNumero(m[1], clavesPropias360(env)) : null;
  if (propia) return { clave: propia.clave, propia: true };
  const compartida = env.D360_WEBHOOK_CLAVE;
  return compartida && compartida.length >= 16 ? { clave: compartida, propia: false } : null;
}

/** Dos números son el mismo (con o sin el «1» de México). */
export function mismoNumero(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!soloDigitos(a) || !soloDigitos(b)) return false;
  const va = new Set(variantesNumero(a!));
  return variantesNumero(b!).some((d) => va.has(d));
}

/** Compara en tiempo constante (también sin revelar el largo: se comparan los SHA-256). */
function igual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a, "utf8").digest();
  const hb = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(ha, hb);
}

export type Puerta360 = { tipo: "propia"; digitos: string } | { tipo: "compartida" };

/**
 * Por qué puerta entró un aviso: la palabra propia de un número (`D360_WEBHOOK_CLAVE_<dígitos>`) o la compartida (`D360_WEBHOOK_CLAVE`).
 * Null = ninguna coincide (o no hay ninguna configurada): el aviso no entra. Todas las comparaciones son en tiempo constante.
 */
export function puerta360(clave: string | null | undefined, env: Env = process.env): Puerta360 | null {
  if (!clave) return null;
  let r: Puerta360 | null = null;
  // Se comparan todas (sin cortar en la primera) para no dar pistas por el tiempo.
  for (const [digitos, propia] of clavesPropias360(env)) if (igual(clave, propia) && !r) r = { tipo: "propia", digitos };
  const compartida = env.D360_WEBHOOK_CLAVE;
  if (compartida && igual(clave, compartida) && !r) r = { tipo: "compartida" };
  return r;
}

export interface NumeroRegistrado {
  phoneNumberId: string;
  numero: string | null;
}

export interface Contexto360 {
  /** Las filas de `whatsapp_numeros`. */
  registrados: NumeroRegistrado[];
  /** Los dígitos de `whatsapp_numeros_previstos` (números que todavía no escribieron) y el de `D360_NUMERO`. */
  previstos: string[];
  /** Los dígitos de las `D360_API_KEY_<dígitos>` configuradas. */
  conClaveApi: string[];
  propias: Map<string, string>;
  /** `D360_SANDBOX=1`: el sandbox no manda el número de la empresa (`metadata`). */
  sandbox: boolean;
}

/**
 * ¿Esta puerta puede escribir en ese número de la empresa? (La compartida, solo en los que no tienen palabra propia.) `phoneNumberId`: el id del
 * número registrado, que también vale como sus dígitos (los guardados con su id en vez del número, migración 0314).
 */
function puertaDelNumero(puerta: Puerta360, numero: string | null, propias: Map<string, string>, phoneNumberId: string | null = null): boolean {
  const id = soloDigitos(phoneNumberId);
  if (puerta.tipo === "propia") return mismoNumero(numero, puerta.digitos) || (!!id && id === puerta.digitos);
  return !clavePropiaDeNumero(numero, propias) && !(id && propias.has(id));
}

/** «si»: entra por esta puerta; «otraPuerta»: es un número de la empresa pero su dirección es otra; «no»: no es de la empresa. */
export type Veredicto360 = "si" | "otraPuerta" | "no";
const veredicto = (deLaEmpresa: boolean, puertaBien: boolean): Veredicto360 => (!deLaEmpresa ? "no" : puertaBien ? "si" : "otraPuerta");

/**
 * Un aviso de mensajes que dice venir del número `phoneNumberId` (y `numeroAviso`, el `display_phone_number` del cuerpo): el número tiene que
 * ser de la empresa y de esta puerta. Para uno ya registrado manda lo guardado (su `numero` y su id), no lo que diga el cuerpo; uno nuevo solo
 * es de la empresa si está previsto (o es el de `D360_NUMERO`) o tiene su clave de 360dialog y ningún número registrado tiene ya esos dígitos.
 */
export function veredictoNumero360(puerta: Puerta360, phoneNumberId: string | null, numeroAviso: string | null, ctx: Contexto360): Veredicto360 {
  // Sin número de la empresa: solo el sandbox (que no lo manda), y solo por la puerta compartida.
  if (!phoneNumberId || phoneNumberId === NUMERO_360_SIN_ID) return ctx.sandbox && puerta.tipo === "compartida" ? "si" : "no";
  const registrado = ctx.registrados.find((r) => r.phoneNumberId === phoneNumberId);
  if (registrado) return veredicto(true, puertaDelNumero(puerta, registrado.numero, ctx.propias, registrado.phoneNumberId));
  // Un número nuevo: tiene que estar anunciado y no ser uno que ya existe con otro id.
  if (!soloDigitos(numeroAviso)) return "no";
  const anunciado = [...ctx.previstos, ...ctx.conClaveApi].some((d) => mismoNumero(d, numeroAviso));
  if (!anunciado) return "no";
  if (ctx.registrados.some((r) => mismoNumero(r.numero, numeroAviso))) return "no";
  return veredicto(true, puertaDelNumero(puerta, numeroAviso, ctx.propias));
}

/** ¿Un aviso de mensajes de ese número puede entrar por esta puerta? (`veredictoNumero360` === «si».) */
export function numeroAceptado360(puerta: Puerta360, phoneNumberId: string | null, numeroAviso: string | null, ctx: Contexto360): boolean {
  return veredictoNumero360(puerta, phoneNumberId, numeroAviso, ctx) === "si";
}

/** Un aviso del número (límite de envío, `phone_number_quality_update`) solo trae sus dígitos: tiene que ser uno registrado y de esta puerta. */
export function veredictoNumeroDeCuenta360(puerta: Puerta360, numero: string | null, ctx: Contexto360): Veredicto360 {
  const registrado = ctx.registrados.find((r) => mismoNumero(r.numero, numero));
  if (!registrado) return "no";
  return veredicto(true, puertaDelNumero(puerta, registrado.numero, ctx.propias, registrado.phoneNumberId));
}

export function numeroDeCuentaAceptado360(puerta: Puerta360, numero: string | null, ctx: Contexto360): boolean {
  return veredictoNumeroDeCuenta360(puerta, numero, ctx) === "si";
}

/** Los campos que son de un número (traen `metadata.phone_number_id`). */
const CAMPOS_DE_NUMERO = new Set(["messages", "smb_message_echoes", "history", "smb_app_state_sync"]);

/**
 * El aviso con solo lo que puede entrar por esta puerta: cada cambio de un número (mensajes, estados, ecos, historial) se queda solo si su
 * número es aceptado; el límite del número, si sus dígitos son de un número aceptado; los avisos de la cuenta (plantillas, restricciones),
 * que no traen número, se quedan. Devuelve cuántos cambios se descartaron (para los registros; nunca su contenido) y, de esos, cuántos son de
 * un número de la empresa que llegó por la dirección que no es la suya (`otraPuerta`: la ruta pide que 360dialog lo reintente).
 */
export function filtrarAviso360(aviso: unknown, puerta: Puerta360, ctx: Contexto360): { aviso: unknown; descartados: number; otraPuerta: number } {
  const a = obj(aviso);
  if (!Array.isArray(a.entry)) return { aviso, descartados: 0, otraPuerta: 0 };
  let descartados = 0;
  let otraPuerta = 0;
  const entradas: unknown[] = [];
  for (const entrada of lista(a.entry)) {
    const e = obj(entrada);
    const cambios = lista(e.changes).filter((cambio) => {
      const c = obj(cambio);
      const campo = texto(c.field) ?? "";
      const valor = obj(c.value);
      const meta = valor.metadata === undefined ? null : obj(valor.metadata);
      let v: Veredicto360 = "si";
      if (CAMPOS_DE_NUMERO.has(campo) || meta) v = veredictoNumero360(puerta, texto(meta?.phone_number_id), texto(meta?.display_phone_number), ctx);
      else if (campo === "phone_number_quality_update") v = veredictoNumeroDeCuenta360(puerta, texto(valor.display_phone_number), ctx);
      if (v !== "si") descartados++;
      if (v === "otraPuerta") otraPuerta++;
      return v === "si";
    });
    if (cambios.length) entradas.push({ ...e, changes: cambios });
    else if (!lista(e.changes).length) entradas.push(e);
  }
  return descartados ? { aviso: { ...a, entry: entradas }, descartados, otraPuerta } : { aviso, descartados: 0, otraPuerta: 0 };
}

/**
 * Cómo está la palabra del webhook de cada número de 360dialog (para Estado del sistema › Secretos propios; nunca el valor). Un número
 * con clave propia de 360dialog (`D360_API_KEY_<dígitos>`) sin su `D360_WEBHOOK_CLAVE_<dígitos>` queda pendiente: sigue entrando por la
 * dirección compartida.
 */
export function estadoClavesWebhook360(env: Env = process.env): { nombre: string; estado: "propio" | "falta" | "corto" }[] {
  const propias = clavesPropias360(env);
  const cortas = new Set(clavesPropiasCortas360(env));
  return numerosConClaveApi360(env).map((d) => {
    const propia = clavePropiaDeNumero(d, propias);
    const nombre = propia ? variableClaveWebhook360(propia.digitos) : variableClaveWebhook360(d);
    const corta = variantesNumero(d).some((v) => cortas.has(variableClaveWebhook360(v)));
    return { nombre, estado: propia ? "propio" : corta ? "corto" : "falta" };
  });
}
