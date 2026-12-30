// La IA de iComfly se queda sin créditos (30 dic 2026, pedido de Jhokser): iComfly responde los chats con su propio proveedor de IA (DeepSeek) y, cuando se acaba el saldo, el bot deja de
// contestar y pasa los chats a «requerimiento humano». iComfly lo avisa en su panel pero no al sistema, así que el sistema lo busca en los registros de errores del bot (`get_bot_logs`) y le
// avisa a Jhokser. Lógica pura, con prueba; lo que toca la red está en `ia-icomfly-servidor.ts`.

type Obj = Record<string, unknown>;
const esObjeto = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

/** Lo que dicen los proveedores de IA cuando ya no hay saldo (DeepSeek, OpenAI, Anthropic y los avisos en español de iComfly). */
export const PATRON_SIN_CREDITOS =
  /insufficient[\s_-]*(balance|funds|credits?|quota)|insufficient_quota|saldo\s+insuficiente|sin\s+(saldo|cr[eé]ditos?)|cr[eé]ditos?[^.\n]{0,40}(agot|insuficien|termin|acab)|se\s+(agotaron|acabaron)[^.\n]{0,20}cr[eé]ditos|out\s+of\s+credits?|payment\s+required|exceeded\s+your\s+(current\s+)?quota|quota\s+exceeded|balance\s+(is\s+)?(too\s+low|insufficient)/i;

/** Sin teléfonos, correos ni enlaces (un registro de error puede traer lo que escribió un cliente). */
const limpiar = (t: string) =>
  t
    .replace(/https?:\/\/\S+/gi, "(enlace)")
    .replace(/\S+@\S+\.\S+/g, "(correo)")
    .replace(/\+?\d[\d\s().+-]{6,}\d/g, "#")
    .replace(/\s+/g, " ")
    .trim();

export interface EntradaDeLog {
  fuente: string;
  texto: string;
  /** Cuándo pasó, en milisegundos, si la entrada lo dice. */
  en: number | null;
}

const CLAVES_DE_FECHA = ["created_at", "timestamp", "fecha", "date", "time", "at", "ts"];
const fechaDe = (e: Obj): number | null => {
  for (const k of CLAVES_DE_FECHA) {
    const v = e[k];
    if (typeof v === "number" && Number.isFinite(v)) return v > 1e12 ? v : v * 1000;
    if (typeof v === "string") {
      const t = Date.parse(v);
      if (Number.isFinite(t)) return t;
    }
  }
  return null;
};

/** Las entradas de los registros del bot (`chatbot_logs` y `ai_agent_logs`) o, si la respuesta viene de otra forma, de cualquier lista `entries` o `logs`. */
export function entradasDeLogs(datos: unknown): EntradaDeLog[] {
  const salida: EntradaDeLog[] = [];
  const tomar = (fuente: string, lista: unknown) => {
    if (!Array.isArray(lista)) return;
    for (const e of lista.slice(0, 200)) {
      const texto = typeof e === "string" ? e : esObjeto(e) ? JSON.stringify(e) : String(e ?? "");
      if (texto) salida.push({ fuente, texto: texto.slice(0, 1500), en: esObjeto(e) ? fechaDe(e) : null });
    }
  };
  if (esObjeto(datos)) {
    for (const [k, v] of Object.entries(datos)) {
      if (esObjeto(v)) tomar(k, v.entries ?? v.logs ?? v.items);
      else if (k === "entries" || k === "logs" || k === "errores" || k === "errors") tomar(k, v);
    }
  } else if (Array.isArray(datos)) tomar("lista", datos);
  return salida;
}

export interface AnalisisDeLogs {
  entradas: number;
  /** Las que son de las últimas horas, o no dicen cuándo pasaron. */
  recientes: number;
  sinCreditos: boolean;
  /** Un trocito de lo que dijo iComfly, sin datos de clientes. */
  ejemplo: string | null;
}

/** Cuánto atrás se mira: un registro viejo no dice cómo está la IA ahora. */
export const HORAS_RECIENTES = 3;

export function analizarLogs(datos: unknown, ahora: number): AnalisisDeLogs {
  const todas = entradasDeLogs(datos);
  const corte = ahora - HORAS_RECIENTES * 3_600_000;
  const recientes = todas.filter((e) => e.en === null || e.en >= corte);
  const con = recientes.find((e) => PATRON_SIN_CREDITOS.test(e.texto));
  let ejemplo: string | null = null;
  if (con) {
    const m = PATRON_SIN_CREDITOS.exec(con.texto);
    const i = m ? m.index : 0;
    ejemplo = limpiar(con.texto.slice(Math.max(0, i - 60), i + 160)).slice(0, 200);
  }
  return { entradas: todas.length, recientes: recientes.length, sinCreditos: !!con, ejemplo };
}

/** Lo que se guarda de cada tienda entre una lectura y la siguiente. */
export interface EstadoDeIa {
  sinCreditos: boolean;
  desde: number | null;
  avisadoEn: number | null;
  /** «bajo» = quedan pocos créditos; «agotado» = ya no hay. Un estado guardado antes de existir este dato no lo trae. */
  nivel?: NivelDeIa | null;
}

export type NivelDeIa = "bajo" | "agotado";

/** El aviso se repite cada tanto mientras siga sin créditos (si no lo ven, se vuelve a mostrar); si solo quedan pocos, cada día. */
export const REPETIR_AVISO_HORAS = 6;
export const REPETIR_AVISO_BAJO_HORAS = 24;

/**
 * Qué hacer con lo que se acaba de leer: avisar la primera vez, repetirlo cada 6 horas (cada 24 si solo quedan pocos créditos) mientras siga igual, avisar de nuevo cuando pasa de «pocos» a «agotados» y dar
 * por resuelto cuando ya no hay señal. `nivel` se pasa solo cuando se sabe cuál es (con el saldo de DeepSeek); sin él se toma como agotado.
 */
export function decidirAviso(previo: EstadoDeIa | null, sinCreditosAhora: boolean, ahora: number, nivel: NivelDeIa = "agotado"): { estado: EstadoDeIa; avisar: boolean; resuelto: boolean } {
  if (!sinCreditosAhora) return { estado: { sinCreditos: false, desde: null, avisadoEn: null, nivel: null }, avisar: false, resuelto: !!previo?.sinCreditos };
  const seguia = !!previo?.sinCreditos;
  const empeoro = seguia && previo?.nivel === "bajo" && nivel === "agotado";
  const horas = nivel === "bajo" ? REPETIR_AVISO_BAJO_HORAS : REPETIR_AVISO_HORAS;
  const avisar = !seguia || empeoro || ahora - (previo?.avisadoEn ?? 0) >= horas * 3_600_000;
  return { estado: { sinCreditos: true, desde: seguia ? (previo?.desde ?? ahora) : ahora, avisadoEn: avisar ? ahora : (previo?.avisadoEn ?? null), nivel }, avisar, resuelto: false };
}

/** Lo que cuesta quedarse sin saldo: con menos de esto se avisa antes de que se acabe (cada moneda con su monto: 5 dólares o 35 yuanes). */
export const SALDO_BAJO: Record<string, number> = { USD: 5, CNY: 35 };

export interface SaldoDeepseek {
  nivel: "ok" | NivelDeIa | "desconocido";
  /** «12.34 USD», sin nada más de la respuesta. */
  texto: string;
}

/** Lee la respuesta de `GET /user/balance` de DeepSeek: `{ is_available, balance_infos: [{ currency, total_balance }] }`. Lo que no entiende queda «desconocido»: nunca avisa por eso. */
export function analizarSaldo(cuerpo: unknown): SaldoDeepseek {
  if (!esObjeto(cuerpo)) return { nivel: "desconocido", texto: "respuesta sin entender" };
  const infos = Array.isArray(cuerpo.balance_infos) ? cuerpo.balance_infos.filter(esObjeto) : [];
  const info = infos.find((i) => i.currency === "USD") ?? infos[0];
  const total = info ? Number(String(info.total_balance ?? "").replace(",", ".")) : Number.NaN;
  const moneda = info && typeof info.currency === "string" ? info.currency.toUpperCase().slice(0, 5) : "";
  const texto = Number.isFinite(total) ? `${total.toFixed(2)} ${moneda}`.trim() : "sin monto";
  if (cuerpo.is_available === false) return { nivel: "agotado", texto };
  if (!Number.isFinite(total)) return { nivel: "desconocido", texto };
  if (total <= 0) return { nivel: "agotado", texto };
  return { nivel: total < (SALDO_BAJO[moneda] ?? SALDO_BAJO.USD) ? "bajo" : "ok", texto };
}

/** El texto del aviso cuando lo dice el saldo y no los errores del bot. */
export function textoDelAvisoDeSaldo(saldo: SaldoDeepseek): { titulo: string; texto: string } {
  if (saldo.nivel === "agotado")
    return {
      titulo: "iComfly: la IA se quedó sin créditos en todas las tiendas",
      texto: `DeepSeek, el proveedor de IA de iComfly, dice que el saldo es de ${saldo.texto}. Es el mismo para todas las tiendas: el bot ya no contesta y los chats pasan a «requerimiento humano». Recarga el saldo y revisa «Por atender» para responder lo que quedó esperando.`.slice(0, 600),
    };
  return {
    titulo: `iComfly: quedan pocos créditos de IA (${saldo.texto})`,
    texto: `El saldo de DeepSeek, el proveedor de IA de iComfly, es de ${saldo.texto} y es el mismo para todas las tiendas. Recárgalo antes de que se acabe: sin saldo el bot deja de contestar y los chats pasan a «requerimiento humano».`.slice(0, 600),
  };
}

/**
 * El texto del aviso en pantalla. El saldo del proveedor de IA es uno solo para todas las tiendas, así que el aviso es uno y dice en cuáles se vio el error.
 */
export function textoDelAviso(tiendas: string[], ejemplo: string | null): { titulo: string; texto: string } {
  const donde = tiendas.length ? ` Se vio en ${tiendas.slice(0, 6).join(", ")}.` : "";
  return {
    titulo: "iComfly: la IA se quedó sin créditos en todas las tiendas",
    texto: `El proveedor de IA de iComfly reportó que se acabó el saldo, y es el mismo para todas las tiendas: el bot ya no contesta y los chats pasan a «requerimiento humano».${donde} Recarga el saldo y revisa «Por atender» para responder lo que quedó esperando.${ejemplo ? ` Lo que dijo iComfly: «${ejemplo}».` : ""}`.slice(0, 600),
  };
}

/** Para la prueba de la conexión: qué trae `get_bot_logs` con solo errores, sin datos de clientes (cuántas entradas, de dónde y unas muestras cortas). */
export function resumenDeLogs(datos: unknown): string {
  const e = entradasDeLogs(datos);
  if (!e.length) return "sin entradas";
  const porFuente = new Map<string, number>();
  for (const x of e) porFuente.set(x.fuente, (porFuente.get(x.fuente) ?? 0) + 1);
  const muestras = e.slice(0, 4).map((x) => `«${limpiar(x.texto).slice(0, 260)}»`);
  const conSenal = e.filter((x) => PATRON_SIN_CREDITOS.test(x.texto)).length;
  return `${e.length} entradas (${[...porFuente].map(([k, n]) => `${k}: ${n}`).join(", ")}); con señal de saldo: ${conSenal}; muestras: ${muestras.join(" · ")}`;
}
