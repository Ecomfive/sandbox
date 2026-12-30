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
}

/** El aviso se repite cada tanto mientras siga sin créditos (si no lo ven, se vuelve a mostrar). */
export const REPETIR_AVISO_HORAS = 6;

/** Qué hacer con lo que se acaba de leer: avisar la primera vez, repetirlo cada 6 horas mientras siga igual, y dar por resuelto cuando ya no hay señal. */
export function decidirAviso(previo: EstadoDeIa | null, sinCreditosAhora: boolean, ahora: number): { estado: EstadoDeIa; avisar: boolean; resuelto: boolean } {
  if (!sinCreditosAhora) return { estado: { sinCreditos: false, desde: null, avisadoEn: null }, avisar: false, resuelto: !!previo?.sinCreditos };
  const seguia = !!previo?.sinCreditos;
  const avisar = !seguia || ahora - (previo?.avisadoEn ?? 0) >= REPETIR_AVISO_HORAS * 3_600_000;
  return { estado: { sinCreditos: true, desde: seguia ? (previo?.desde ?? ahora) : ahora, avisadoEn: avisar ? ahora : (previo?.avisadoEn ?? null) }, avisar, resuelto: false };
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
