// La prueba de «Por atender» (30 nov 2026, pedido de Jhokser): ¿alguna función de LECTURA del conector de iComfly deja saber qué chats piden un asesor o tienen el bot apagado, sin esperar a que iComfly cambie su conector?
// De cada respuesta se anota lo mínimo para decidirlo: nombres de campos, códigos cortos (intención, acción, estado), las etiquetas de chat que hablan de asesor y los mensajes estándar de la tienda que se repiten.
// Nunca nombres, teléfonos ni lo que escribe un cliente. Lógica pura, con prueba; lo que toca la red está en `icomfly.ts`.

type Obj = Record<string, unknown>;
const esObjeto = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

/** Lo que habla de pasar un chat a una persona. */
export const DE_ASESOR = /requer|human|asesor|traspas|handoff|handover|escala/i;
/** Funciones del conector que podrían servir y todavía no se han mirado (solo se anota su nombre). */
const NOMBRE_QUE_INTERESA = /humano|human|handoff|requer|traspas|etiqueta|log|reparto|desactiv|disabled|notific|alerta|aviso|webhook|atencion|pendient/i;
/** Las funciones que hablan de marcar un chat como leído o no leído (28 dic 2026): se anotan con sus parámetros para ver si iComfly deja marcarlo como no leído. */
export const FUNCIONES_DE_LEIDO = /leid|unread|\bread\b|_read|mark_|marcar|visto|seen/i;
export const funcionesDeLeido = (nombres: readonly string[]) => nombres.filter((n) => FUNCIONES_DE_LEIDO.test(n)).slice(0, 30);
export const nombresQueInteresan = (nombres: readonly string[]) => nombres.filter((n) => NOMBRE_QUE_INTERESA.test(n)).slice(0, 80);

/**
 * Las funciones del conector que hablan de pedidos, guías, envíos, entregas, cancelaciones o de Drop (16 dic 2026, Costa Rica: Drop es el despacho y está conectado a
 * iComfly; hay que ver si por ahí se lee el estado de cada pedido). Solo los nombres, nunca datos. Sin límite de largo en el nombre; hasta 60 nombres.
 */
export const FUNCIONES_DE_PEDIDOS = /pedido|orden|order|guia|envio|drop|entreg|acredit|cancel|transport|despach|courier|fulfil|shipment|venta/i;
export const funcionesDePedidos = (nombres: readonly string[]) => nombres.filter((n) => FUNCIONES_DE_PEDIDOS.test(n)).slice(0, 60);

/**
 * Las funciones del conector que podrían dar la actividad de cada persona del equipo: tiempo conectado, chats contestados, historial de acciones (2 ene 2027, pedido de Jhokser:
 * medir el tiempo y las acciones en iComfly sin depender de la extensión). Solo los nombres, nunca datos; hasta 40.
 */
export const FUNCIONES_DE_ACTIVIDAD = /usuario|equipo|agente|asesor|miembro|staff|productividad|rendimiento|desempe|conectad|actividad|analitic|analytic/i;
/**
 * Las tres funciones de solo lectura del conector que «Probar» llama para ver cómo viene la actividad del equipo (2 ene 2027): quiénes están conectados ahora, el resumen del equipo y la
 * asistencia de hoy. Ninguna lleva parámetros obligatorios. **Nunca se llama una que escribe** (marcar entrada o salida, registrar un pago, incluir en el reparto, configurar intervalos).
 */
export const LECTURAS_DEL_EQUIPO = ["empleados_conectados", "stats_equipo", "asistencia_equipo_hoy"] as const;
export const funcionesDeActividad = (nombres: readonly string[]) => nombres.filter((n) => FUNCIONES_DE_ACTIVIDAD.test(n)).slice(0, 40);

/** Sin números largos, correos ni enlaces. */
export const sinDatos = (t: string) =>
  t
    .replace(/https?:\/\/\S+/gi, "(enlace)")
    .replace(/\S+@\S+\.\S+/g, "(correo)")
    .replace(/\+?\d[\d\s().+-]{2,}\d/g, "#")
    .replace(/\s+/g, " ")
    .trim();

/** Qué valor se le da a un parámetro, según cómo se llame. */
export type Dato = "limite" | "dias" | "etiqueta" | "etiquetaId" | "texto" | "conversacion" | "pedido" | "estado" | "flujo";
export type Valores = Partial<Record<Dato, string | number>>;

function datoDe(nombre: string, tipo: string): Dato | null {
  const n = nombre.toLowerCase();
  if (/^(limite|limit|top|cantidad|max|n)$/.test(n)) return "limite";
  if (/^(dias|days|ultimos_dias|rango_dias)$/.test(n)) return "dias";
  if (/conversa|conversation|chat_id/.test(n)) return "conversacion";
  if (/^(flujo_id|flow_id|flujo|flow)$/.test(n)) return "flujo";
  if (/^(pedido|order|orden|pedido_id|order_id|orden_id|id_pedido|numero_pedido|order_number|pedidoid|orderid|identificador)$/.test(n)) return "pedido";
  if (/^(estado|status)$/.test(n)) return "estado";
  if (/etiqueta|label|tag/.test(n)) return /(^|_)id$/.test(n) || tipo === "integer" || tipo === "number" ? "etiquetaId" : "etiqueta";
  if (/^(texto|query|busqueda|buscar|q|palabra|frase|termino|search|keyword)$/.test(n)) return "texto";
  return null;
}

/**
 * Los argumentos para llamar una función según su esquema: lo obligatorio siempre y, de lo opcional, solo lo que se pida en `fijar`. null si falta algo obligatorio que no se sabe llenar (entonces no se llama).
 */
export function argumentosPara(esquema: unknown, valores: Valores, fijar: readonly Dato[]): Record<string, string | number> | null {
  const e = (esObjeto(esquema) ? esquema : {}) as { properties?: unknown; required?: unknown };
  const propiedades = esObjeto(e.properties) ? e.properties : {};
  const obligatorios = new Set(Array.isArray(e.required) ? e.required.map(String) : []);
  const args: Record<string, string | number> = {};
  for (const [nombre, def] of Object.entries(propiedades)) {
    const tipo = String((esObjeto(def) ? def.type : "") ?? "");
    const dato = datoDe(nombre, tipo);
    const valor = dato ? valores[dato] : undefined;
    if (valor !== undefined && (obligatorios.has(nombre) || fijar.includes(dato!))) args[nombre] = tipo === "string" ? String(valor) : valor;
    else if (obligatorios.has(nombre)) return null;
  }
  return args;
}

/** Los parámetros de una función; los obligatorios llevan «*». */
export function parametrosConObligatorios(esquema: unknown): string[] {
  const e = (esObjeto(esquema) ? esquema : {}) as { properties?: unknown; required?: unknown };
  if (!esObjeto(e.properties)) return [];
  const obligatorios = new Set(Array.isArray(e.required) ? e.required.map(String) : []);
  return Object.keys(e.properties).map((k) => `${k.slice(0, 40)}${obligatorios.has(k) ? "*" : ""}`);
}

/**
 * Cada parámetro de una función con su tipo, los valores que admite (si el esquema los lista) y su descripción, para saber qué significa uno como `solo` sin adivinar. Solo texto del esquema que
 * entrega el conector (nada de datos de clientes); cada parte va recortada.
 */
export function detalleDeParametros(esquema: unknown, maximo = 8): string {
  const e = (esObjeto(esquema) ? esquema : {}) as { properties?: unknown };
  if (!esObjeto(e.properties)) return "";
  return Object.entries(e.properties as Record<string, unknown>)
    .slice(0, maximo)
    .map(([nombre, def]) => {
      const d = (esObjeto(def) ? def : {}) as { type?: unknown; enum?: unknown; description?: unknown };
      const tipo = typeof d.type === "string" ? d.type : "";
      const valores = Array.isArray(d.enum) ? `: ${d.enum.slice(0, 12).map((v) => String(v).slice(0, 30)).join("|")}` : "";
      const nota = typeof d.description === "string" ? ` — ${d.description.replace(/\s+/g, " ").trim().slice(0, 160)}` : "";
      return `${nombre.slice(0, 40)} (${tipo}${valores})${nota}`;
    })
    .join("; ");
}

export interface Etiqueta {
  id: number | null;
  nombre: string;
  chats: number | null;
}

/** La primera lista de la respuesta (la que sea la respuesta misma o la primera que aparezca dentro). */
export function primeraLista(datos: unknown, fondo = 0): unknown[] | null {
  if (Array.isArray(datos)) return datos;
  if (!esObjeto(datos) || fondo > 3) return null;
  for (const v of Object.values(datos)) {
    const l = primeraLista(v, fondo + 1);
    if (l) return l;
  }
  return null;
}

/** Cuántas etiquetas de chat hay y cuáles hablan de pasar a un asesor, con cuántas conversaciones tiene cada una. */
export function etiquetasDeAsesor(datos: unknown): { total: number; deAsesor: Etiqueta[] } {
  const lista = (primeraLista(datos) ?? []).filter(esObjeto);
  const deAsesor = lista.flatMap((x): Etiqueta[] => {
    const nombre = String(x.nombre ?? x.name ?? x.etiqueta ?? x.label ?? "").trim();
    if (!DE_ASESOR.test(nombre)) return [];
    const cuenta = Object.entries(x).find(([k, v]) => typeof v === "number" && /convers|chats|total|count|cantidad/i.test(k))?.[1];
    return [{ id: Number.isInteger(Number(x.id)) && Number(x.id) > 0 ? Number(x.id) : null, nombre: sinDatos(nombre).slice(0, 60), chats: typeof cuenta === "number" ? cuenta : null }];
  });
  return { total: lista.length, deAsesor: deAsesor.slice(0, 10) };
}

const CAMPO_DE_CODIGO = /intent|accion|action|^type$|_type$|tipo|event|status|estado|reason|motivo|source|origen|agent|modo|mode/i;
const CAMPO_PERSONAL = /name|nombre|phone|telefono|content|contenido|message$|mensaje$|text|texto|query|prompt|response|respuesta/i;
/** «intent_name» o «action_name» son códigos, no el nombre de una persona. */
const NOMBRE_DE_CODIGO = /^(intent|action|event)_?name$/i;
/** Un código: sin espacios, corto y sin números largos. */
const esCodigo = (v: string) => /^[\p{L}\p{N}_.:/-]{1,40}$/u.test(v) && !/\d{5,}/.test(v);

/** Los códigos distintos de los campos de intención, acción, estado o motivo, con cuántas veces sale cada uno. */
export function codigosDe(datos: unknown, maximo = 50): string[] {
  const cuentas = new Map<string, number>();
  const ver = (v: unknown, clave: string, dentroDeCodigo: boolean, fondo: number) => {
    if (fondo > 6) return;
    if (Array.isArray(v)) return v.slice(0, 300).forEach((x) => ver(x, clave, dentroDeCodigo, fondo + 1));
    if (esObjeto(v)) {
      for (const [k, x] of Object.entries(v)) if (!/\d{5,}|@/.test(k)) ver(x, k, CAMPO_DE_CODIGO.test(k) && (NOMBRE_DE_CODIGO.test(k) || !CAMPO_PERSONAL.test(k)), fondo + 1);
      return;
    }
    if (dentroDeCodigo && typeof v === "string" && esCodigo(v)) cuentas.set(`${clave}=${v}`, (cuentas.get(`${clave}=${v}`) ?? 0) + 1);
  };
  ver(datos, "", false, 0);
  return [...cuentas]
    .sort((a, b) => Number(DE_ASESOR.test(b[0])) - Number(DE_ASESOR.test(a[0])) || b[1] - a[1])
    .slice(0, maximo)
    .map(([c, n]) => `${c}×${n}`);
}

/** Cuántos elementos trae una respuesta y de qué fecha a qué fecha. */
export function resumenDeLista(datos: unknown): string {
  const lista = primeraLista(datos);
  if (!lista) return "sin lista";
  const fechas: string[] = [];
  for (const x of lista.slice(0, 500)) {
    if (!esObjeto(x)) continue;
    for (const [k, v] of Object.entries(x)) {
      if (/created|creado|fecha|date|_at$/i.test(k) && typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)) fechas.push(v.slice(0, 10));
    }
  }
  fechas.sort();
  return `${lista.length} elementos${fechas.length ? ` (${fechas[0]} a ${fechas[fechas.length - 1]})` : ""}`;
}

/**
 * Los mensajes que mandó la tienda y se repiten igual en al menos 3 conversaciones distintas (así se reconoce el aviso estándar de traspaso a un asesor). Lo que escribe un cliente no se mira.
 */
export function mensajesRepetidos(datos: unknown, maximo = 5): string[] {
  const porTexto = new Map<string, Set<string>>();
  const ver = (v: unknown, conversacion: string | null, fondo: number) => {
    if (fondo > 6) return;
    if (Array.isArray(v)) return v.slice(0, 400).forEach((x) => ver(x, conversacion, fondo + 1));
    if (!esObjeto(v)) return;
    const suya = v.conversation_id ?? v.conversacion_id ?? v.chat_id;
    const c = suya === undefined || suya === null ? conversacion : String(suya);
    const contenido = v.content ?? v.contenido ?? v.mensaje ?? v.text ?? v.body;
    const deLaTienda = v.direction === "outbound" || (v.direction === undefined && /bot|assistant|agent|system|store|tienda|^ai$/i.test(String(v.sender_type ?? v.remitente ?? "")));
    if (deLaTienda && c && typeof contenido === "string") {
      const t = sinDatos(contenido).slice(0, 200);
      if (t) porTexto.set(t, (porTexto.get(t) ?? new Set()).add(c));
    }
    for (const x of Object.values(v)) if (typeof x === "object") ver(x, c, fondo + 1);
  };
  ver(datos, null, 0);
  return [...porTexto]
    .filter(([, chats]) => chats.size >= 3)
    .sort((a, b) => b[1].size - a[1].size)
    .slice(0, maximo)
    .map(([t, chats]) => `${chats.size} chats: «${t}»`);
}

/** El canal que dice iComfly de una conversación; «sin dato» si no lo dice. */
const canalDe = (v: unknown) => (typeof v === "string" && /^[A-Za-z_ -]{1,30}$/.test(v.trim()) ? v.trim().toLowerCase() : "sin dato");

/** Si el número llega completo, solo en parte («•••1958») o no llega. */
export function estadoDelNumero(v: unknown): "completo" | "en parte" | "sin número" {
  const t = String(v ?? "");
  const digitos = t.replace(/\D/g, "").length;
  return digitos >= 7 && !/[•*xX…]/.test(t) ? "completo" : digitos >= 2 ? "en parte" : "sin número";
}

const cuentaDe = (claves: string[]) => {
  const n = new Map<string, number>();
  for (const k of claves) n.set(k, (n.get(k) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}: ${v}`).join("; ") || "ninguno";
};

/**
 * Cuántas conversaciones hay por canal y con o sin número, en las recientes y entre las pendientes de respuesta (3 dic 2026: para saber si un chat sin número
 * es de otro canal o si iComfly simplemente no entrega el dato). Solo cuentas. `sinNumero`: las que habría que abrir para ver si el detalle sí lo trae,
 * primero las pendientes.
 */
export function canalesYNumeros(recientes: unknown, pendientes: unknown): { lineas: string[]; sinNumero: { id: number; canal: string }[] } {
  const chats = (primeraLista((recientes as Obj | null)?.conversaciones ?? recientes) ?? []).filter(esObjeto);
  const porId = new Map(chats.map((c) => [Number(c.id), { canal: canalDe(c.platform), numero: estadoDelNumero(c.phone_number) }]));
  const esperan = new Set(((esObjeto(pendientes) && Array.isArray(pendientes.pendientes) ? pendientes.pendientes : []) as unknown[]).filter(esObjeto).map((p) => Number(p.conversation_id)));
  const sinNumero = [...porId]
    .filter(([id, c]) => Number.isInteger(id) && id > 0 && c.numero === "sin número")
    .sort((a, b) => Number(esperan.has(b[0])) - Number(esperan.has(a[0])))
    .map(([id, c]) => ({ id, canal: c.canal }));
  const frase = (c: { canal: string; numero: string }) => `canal ${c.canal}, ${c.numero}`;
  return {
    lineas: [
      `recientes (${porId.size}): ${cuentaDe([...porId.values()].map(frase))}`,
      `pendientes de respuesta (${esperan.size}): ${cuentaDe([...esperan].map((id) => (porId.has(id) ? frase(porId.get(id)!) : "no está entre las recientes")))}`,
    ],
    sinNumero,
  };
}

/** Al abrir los chats que la lista da sin número: si el detalle sí lo trae, por canal. */
export function detalleSinNumero(abiertos: readonly { canal: string; contacto: unknown }[]): string {
  return cuentaDe(abiertos.map((a) => `canal ${a.canal}, detalle ${estadoDelNumero(esObjeto(a.contacto) ? a.contacto.phone_number : null)}`));
}

/** Los campos de una respuesta que dicen en qué va un pedido (estado, transportadora, recaudo, acreditado…). */
const CAMPO_DE_ESTADO = /estado|status|situacion|state|recaudo|acredit|novedad|transportadora|courier|carrier|logist|entrega|despacho|guia_estado|evento|event/i;

/**
 * Qué valores toman los campos de estado de una lista de pedidos, con cuántas veces sale cada uno («estado=ENTREGADO (3)»): solo textos cortos que no parezcan una
 * guía, un teléfono ni un correo, nunca nombres ni direcciones. Sirve para ver cómo refleja iComfly lo que pasa en Drop (16 dic 2026).
 */
export function valoresDeEstado(datos: unknown, max = 30): string[] {
  const cuenta = new Map<string, number>();
  const ver = (v: unknown, fondo: number) => {
    if (Array.isArray(v)) return void v.slice(0, 300).forEach((x) => ver(x, fondo + 1));
    if (!esObjeto(v) || fondo > 5) return;
    for (const [k, x] of Object.entries(v)) {
      if (typeof x === "string" && CAMPO_DE_ESTADO.test(k)) {
        const t = x.trim();
        if (t && t.length <= 40 && !/\d{5,}|@|https?:/i.test(t)) cuenta.set(`${k.slice(0, 40)}=${t}`, (cuenta.get(`${k.slice(0, 40)}=${t}`) ?? 0) + 1);
      } else ver(x, fondo + 1);
    }
  };
  ver(datos, 0);
  return [...cuenta.entries()].sort((a, b) => b[1] - a[1]).slice(0, max).map(([k, n]) => `${k} (${n})`);
}

/** Los nombres de una lista de configuración (estados, transportadoras): el campo «nombre», «name», «label» o «estado» de cada elemento, o el texto si son textos sueltos. */
export function nombresDeLista(datos: unknown, max = 60): string[] {
  const lista = primeraLista(datos) ?? (esObjeto(datos) ? Object.keys(datos) : []);
  const nombres = lista
    .map((x) => (typeof x === "string" ? x : esObjeto(x) ? (["nombre", "name", "label", "estado", "titulo", "key", "clave"].map((k) => x[k]).find((v) => typeof v === "string") as string | undefined) : undefined))
    .filter((t): t is string => !!t && t.length <= 60 && !/@|https?:/i.test(t));
  return nombres.slice(0, max);
}

/** El identificador del primer pedido de una lista (para pedir su detalle), si es corto. */
export function primerPedido(datos: unknown): string | number | null {
  const lista = primeraLista(datos);
  const x = lista?.find(esObjeto);
  if (!x) return null;
  // El número de orden primero (es lo que el equipo ve); el detalle también acepta el ID interno.
  for (const k of ["order_number", "numero", "number", "id", "pedido_id", "order_id", "pedido"]) {
    const v = x[k];
    if ((typeof v === "string" && v.length <= 60) || typeof v === "number") return v;
  }
  return null;
}

/** Cuántos mensajes hay de cada remitente y tipo (admin × texto, bot × plantilla…): solo cuentas, ningún dato de un cliente (18 dic 2026). */
export function cruceRemitenteTipo(mensajes: readonly unknown[]): string {
  const cuenta = new Map<string, number>();
  for (const m of mensajes) {
    if (!m || typeof m !== "object") continue;
    const o = m as Record<string, unknown>;
    const quien = typeof o.sender_type === "string" ? o.sender_type : "?";
    const tipo = typeof o.message_type === "string" ? o.message_type : "?";
    const k = `${quien} × ${tipo}`;
    cuenta.set(k, (cuenta.get(k) ?? 0) + 1);
  }
  return [...cuenta.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ×${n}`).join(", ") || "ninguno";
}
