// Qué se puede conectar en un espacio y con qué datos. Cada dato lleva el MISMO nombre que su variable de Vercel en el Espacio 1: así el código que usa la conexión es uno solo y
// lo único que cambia es de dónde sale el valor (`credenciales.ts`). Puro: lo usan el servidor y la pantalla. Prueba en `catalogo-conexiones.test.ts`.

export type FormatoCampo = "clave" | "texto" | "dominio-shopify" | "telefono" | "correo" | "correos" | "remitente" | "numeros";

export interface CampoConexion {
  /** El nombre de la variable; `{X}` es la tienda, el número o el país cuando el servicio se repite. */
  variable: string;
  etiqueta: string;
  formato: FormatoCampo;
  opcional?: boolean;
  ayuda?: string;
}

export interface ServicioConexion {
  clave: string;
  nombre: string;
  para: string;
  /** Si se conecta varias veces: qué lo distingue. */
  repetible?: "tienda" | "numero" | "pais";
  campos: CampoConexion[];
  /** Variables que el servidor inventa al guardar (la palabra secreta de un webhook). */
  inventa?: string[];
  /** Adonde manda sus avisos: la dirección se muestra para pegarla en el otro sistema. */
  webhook?: string;
  /** Los dominios que se abren al tener la conexión. */
  hosts: string[];
}

export const SERVICIOS_CONEXION: readonly ServicioConexion[] = [
  {
    clave: "shopify",
    nombre: "Tiendas Shopify",
    para: "Pedidos, productos, etiquetas y guías de cada tienda. La app se crea en el Dev Dashboard de Shopify y se instala en la tienda.",
    repetible: "tienda",
    campos: [
      { variable: "SHOPIFY_{X}_DOMINIO", etiqueta: "Dominio", formato: "dominio-shopify", ayuda: "mitienda.myshopify.com" },
      { variable: "SHOPIFY_{X}_CLIENT_ID", etiqueta: "Client ID", formato: "clave" },
      { variable: "SHOPIFY_{X}_CLIENT_SECRET", etiqueta: "Client secret", formato: "clave" },
    ],
    hosts: ["myshopify.com"],
  },
  {
    clave: "whatsapp",
    nombre: "WhatsApp (360dialog)",
    para: "La bandeja del CRM: recibir y contestar por cada número de la empresa.",
    repetible: "numero",
    campos: [{ variable: "D360_API_KEY_{X}", etiqueta: "Clave de 360dialog", formato: "clave" }],
    inventa: ["D360_WEBHOOK_CLAVE_{X}"],
    hosts: ["360dialog.io"],
  },
  {
    clave: "meta-ads",
    nombre: "Anuncios de Meta",
    para: "Leer las campañas, el gasto y los resultados. Solo consulta.",
    campos: [{ variable: "META_ADS_ACCESS_TOKEN", etiqueta: "Token de acceso", formato: "clave" }],
    hosts: ["graph.facebook.com"],
  },
  {
    clave: "monday",
    nombre: "Monday",
    para: "Despachos, entregas y postventa.",
    campos: [{ variable: "MONDAY_API_TOKEN", etiqueta: "Token de la API", formato: "clave" }],
    hosts: ["monday.com"],
  },
  {
    clave: "effi",
    nombre: "Effi",
    para: "Artículos y precios de Effi.",
    campos: [{ variable: "EFFI_API_KEY", etiqueta: "Llave de la API", formato: "clave" }],
    hosts: ["effi.com.co", "effisystems.com"],
  },
  {
    clave: "lilibot",
    nombre: "Lilibot",
    para: "El chat de una tienda de Venezuela y los precios de sus productos en el bot. Por ahora solo consulta.",
    campos: [{ variable: "LILIBOT_API_TOKEN", etiqueta: "Token de la API", formato: "clave" }],
    hosts: ["lilibot.co"],
  },
  {
    clave: "claude",
    nombre: "IA de Claude",
    para: "El asistente, el CRM y la lectura de facturas y extractos.",
    campos: [{ variable: "ANTHROPIC_API_KEY", etiqueta: "Clave de la API", formato: "clave" }],
    hosts: ["anthropic.com"],
  },
  {
    clave: "openai",
    nombre: "IA de OpenAI",
    para: "Textos de publicaciones y transcripción de audios.",
    campos: [{ variable: "OPENAI_API_KEY", etiqueta: "Clave de la API", formato: "clave" }],
    hosts: ["openai.com"],
  },
  {
    clave: "deepseek",
    nombre: "Saldo de DeepSeek (IA de iComfly)",
    para: "Avisar cuando se acaban los créditos de la IA de iComfly. Solo consulta el saldo.",
    campos: [{ variable: "DEEPSEEK_API_KEY", etiqueta: "Llave de la API", formato: "clave" }],
    hosts: ["deepseek.com"],
  },
  {
    clave: "gemini",
    nombre: "IA de Gemini",
    para: "Imágenes de landings y publicaciones, análisis de videos y traducción.",
    campos: [{ variable: "GEMINI_API_KEY", etiqueta: "Clave de la API", formato: "clave" }],
    hosts: ["generativelanguage.googleapis.com"],
  },
  {
    clave: "zadarma",
    nombre: "Llamadas (Zadarma)",
    para: "Llamar a los clientes desde el pedido. Una cuenta por país.",
    repetible: "pais",
    campos: [
      { variable: "ZADARMA_{X}_KEY", etiqueta: "Key", formato: "clave" },
      { variable: "ZADARMA_{X}_SECRET", etiqueta: "Secret", formato: "clave" },
      { variable: "ZADARMA_{X}_SIP", etiqueta: "Extensión SIP", formato: "numeros", opcional: true },
    ],
    hosts: ["zadarma.com"],
  },
  {
    clave: "landings",
    nombre: "Shopify para landings",
    para: "La tienda donde el generador de landings publica sus productos.",
    campos: [
      { variable: "SHOPIFY_TIENDA", etiqueta: "Dominio", formato: "dominio-shopify", ayuda: "mitienda.myshopify.com" },
      { variable: "SHOPIFY_CLIENT_ID", etiqueta: "Client ID", formato: "clave" },
      { variable: "SHOPIFY_CLIENT_SECRET", etiqueta: "Client secret", formato: "clave" },
    ],
    hosts: ["myshopify.com"],
  },
  {
    clave: "chatmaid",
    nombre: "Avisos a clientes (Chatmaid)",
    para: "Confirmación y aviso de despacho por WhatsApp.",
    campos: [
      { variable: "CHATMAID_API_KEY", etiqueta: "Clave de la API", formato: "clave" },
      { variable: "CHATMAID_DESDE", etiqueta: "Número que envía", formato: "telefono" },
      { variable: "CHATMAID_WEBHOOK_SECRET", etiqueta: "Secreto del webhook", formato: "clave", opcional: true },
    ],
    webhook: "/api/ventas/chatmaid",
    hosts: ["chatmaid.net", "chatmaid.com"],
  },
  {
    clave: "correo-gmail",
    nombre: "Correo (Gmail)",
    para: "Los avisos e informes que salen por correo, desde una cuenta de Google con «contraseña de aplicación».",
    campos: [
      { variable: "SMTP_USER", etiqueta: "Cuenta", formato: "correo" },
      { variable: "SMTP_PASS", etiqueta: "Contraseña de aplicación", formato: "clave" },
      { variable: "SMTP_FROM", etiqueta: "Nombre y correo que se ven", formato: "remitente", opcional: true, ayuda: "Mi empresa <avisos@miempresa.com>" },
    ],
    hosts: [],
  },
  {
    clave: "correo-resend",
    nombre: "Correo (Resend)",
    para: "Lo mismo, por Resend. Si están los dos, sale por este.",
    campos: [
      { variable: "RESEND_API_KEY", etiqueta: "Clave de la API", formato: "clave" },
      { variable: "RESEND_FROM", etiqueta: "Nombre y correo que se ven", formato: "remitente", ayuda: "Mi empresa <avisos@miempresa.com>" },
    ],
    hosts: ["resend.com"],
  },
  {
    clave: "instagram",
    nombre: "Instagram (fuentes)",
    para: "Lo que el equipo comparte por mensaje directo entra al Testing Lab.",
    campos: [
      { variable: "INSTAGRAM_ACCESS_TOKEN", etiqueta: "Token de acceso", formato: "clave" },
      { variable: "INSTAGRAM_APP_SECRET", etiqueta: "Secreto de la app", formato: "clave" },
      { variable: "INSTAGRAM_VERIFY_TOKEN", etiqueta: "Token de verificación", formato: "clave" },
      { variable: "INSTAGRAM_REMITENTES", etiqueta: "IDs de quienes mandan", formato: "numeros", ayuda: "Separados por comas" },
    ],
    webhook: "/api/instagram/webhook",
    hosts: ["graph.instagram.com"],
  },
  {
    clave: "giphy",
    nombre: "GIF (Giphy)",
    para: "Buscar GIF en la bandeja.",
    campos: [{ variable: "GIPHY_API_KEY", etiqueta: "Clave de la API", formato: "clave" }],
    hosts: ["giphy.com"],
  },
  {
    clave: "empresa",
    nombre: "Datos de la empresa",
    para: "Lo que sale en recibos y paquetes, y a quién llegan los avisos del sistema.",
    campos: [
      { variable: "RECIBO_EMPRESA_NOMBRE", etiqueta: "Razón social", formato: "texto" },
      { variable: "RECIBO_EMPRESA_RUC", etiqueta: "RUC o cédula jurídica", formato: "texto", opcional: true },
      { variable: "NOTIFICACIONES_EMAIL", etiqueta: "Correos que reciben los avisos", formato: "correos", opcional: true, ayuda: "Separados por comas" },
    ],
    hosts: [],
  },
];

export const servicioDe = (clave: string) => SERVICIOS_CONEXION.find((s) => s.clave === clave) ?? null;

/**
 * Lo que se conecta entrando con la cuenta en su propia pantalla (no hay clave que pegar): cada espacio guarda sus accesos en su propia tabla. La «app» con la que se pide el
 * permiso es de la plataforma, igual que cuando varias empresas usan el mismo programa de contabilidad.
 */
export const CONEXIONES_CON_CUENTA = [
  { nombre: "QuickBooks", href: "/cierre-mes/quickbooks" },
  { nombre: "Facturas por Gmail", href: "/facturas-equipo" },
  { nombre: "iComfly", href: "/tienda-tiendas" },
] as const;

const escapar = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const patronDe = (v: string) => new RegExp(`^${escapar(v).replace("\\{X\\}", "([A-Z0-9_]{1,40})")}$`);
const TODAS = SERVICIOS_CONEXION.flatMap((s) => [...s.campos.map((c) => c.variable), ...(s.inventa ?? [])]).map(patronDe);
/** Otras variables que en Vercel también son conexiones del Espacio 1, aunque no se ofrezcan en la pantalla. */
const OTRAS_DEL_PRINCIPAL =
  /^(CHATGPT_API_KEY|META_ADS_ESCRITURA_TOKEN|CHATMAID_DESDE_.+|D360_(API_KEY|WEBHOOK_CLAVE|NUMERO|SANDBOX)|WHATSAPP_(TOKEN|WABA_ID|APP_SECRET|VERIFY_TOKEN|API_URL|API_TOKEN|INSTANCIA)|SHOPIFY_(TIENDAS|ADMIN_TOKEN|WEBHOOK_SECRET)|SMTP_(HOST|PORT))$/;

/** ¿Esta variable es una conexión de un espacio (y por eso nunca se comparte)? */
export const esDeConexion = (variable: string): boolean => TODAS.some((p) => p.test(variable)) || OTRAS_DEL_PRINCIPAL.test(variable);

/** Lo que hay en Vercel y es de la plataforma, igual para todos: qué modelo de IA, qué versión de una API, la app con la que se pide permiso a QuickBooks o Gmail. */
export const DE_PLATAFORMA: readonly string[] = [
  "AI_PROVEEDOR", "AI_PROVEEDOR_CRM", "ANTHROPIC_MODEL", "ANTHROPIC_MODEL_ASISTENTE", "ANTHROPIC_MODEL_FACTURAS", "OPENAI_MODEL", "OPENAI_TRANSCRIBE_MODEL",
  "GEMINI_IMAGE_MODEL", "GEMINI_IMAGE_PRICE_USD", "GEMINI_TEXT_MODEL", "GEMINI_VIDEO_MODEL", "META_ADS_API_VERSION", "WHATSAPP_API_VERSION", "SHOPIFY_API_VERSION",
  "PORTAL_URL", "VERCEL_PROJECT_PRODUCTION_URL", "D360_WEBHOOK_BASE", "PLANTILLAS_LLEGADA_AUTO_META", "INSTAGRAM_LECTURA_PUBLICA",
  "QBO_CLIENT_ID", "QBO_CLIENT_SECRET", "QBO_REDIRECT_URI", "QBO_TOKEN_KEY", "QBO_ENTORNO", "GMAIL_CLIENT_ID", "GMAIL_CLIENT_SECRET", "GMAIL_REDIRECT_URI", "FACTURAS_TOKEN_KEY",
  "INTEGRACIONES_TOKEN_KEY", "ICOMFLY_TOKEN_KEY",
];

const sinTildes = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Lo que distingue una conexión de otra del mismo servicio, como va en el nombre de la variable: «Mi Tienda» → MI_TIENDA, «+507 6123-4567» → 50761234567, «pa» → PA. */
export function cualNormal(servicio: ServicioConexion, texto: string): string | null {
  if (!servicio.repetible) return "";
  const t = texto.trim();
  if (servicio.repetible === "numero") {
    const d = t.replace(/\D/g, "");
    return d.length >= 7 && d.length <= 15 ? d : null;
  }
  if (servicio.repetible === "pais") return /^[a-z]{2}$/i.test(t) ? t.toUpperCase() : null;
  const n = sinTildes(t).toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  return n.length >= 2 && n.length <= 40 ? n : null;
}

export const variableDe = (plantilla: string, cual: string) => plantilla.replace("{X}", cual);

const CORREO = /^[^\s@<>,;]+@[^\s@<>,;]+\.[a-z]{2,}$/i;

/** El valor limpio, o por qué no sirve. Un salto de línea nunca entra (rompería una cabecera). */
export function valorLimpio(campo: CampoConexion, crudo: string): { valor: string } | { error: string } {
  const v = crudo.trim();
  const mal = (como: string) => ({ error: `${campo.etiqueta}: ${como}` });
  if (/[\u0000-\u001f\u007f]/.test(v)) return mal("no puede tener saltos de línea.");
  if (v.length > 4000) return mal("es demasiado largo.");
  switch (campo.formato) {
    case "clave":
      return v.length < 4 ? mal("está incompleto.") : /[^\x20-\x7e]/.test(v) ? mal("tiene letras que una clave no lleva.") : { valor: v };
    case "dominio-shopify": {
      const d = v.toLowerCase().replace(/^https?:\/\//, "").split(/[/?#]/)[0];
      const completo = d && !d.includes(".") ? `${d}.myshopify.com` : d;
      return /^[a-z0-9][a-z0-9-]{0,60}\.myshopify\.com$/.test(completo) ? { valor: completo } : mal("tiene que ser como mitienda.myshopify.com.");
    }
    case "telefono": {
      const d = v.replace(/\D/g, "");
      return d.length >= 7 && d.length <= 15 ? { valor: `+${d}` } : mal("escribe el número con el código del país.");
    }
    case "numeros":
      return /^\d{2,30}(\s*,\s*\d{2,30})*$/.test(v) ? { valor: v.replace(/\s+/g, "") } : mal("solo números (separados por comas si son varios).");
    case "correo":
      return CORREO.test(v) ? { valor: v } : mal("no es un correo.");
    case "correos": {
      const l = v.split(/[,;\s]+/).filter(Boolean);
      return l.length && l.every((c) => CORREO.test(c)) ? { valor: l.join(",") } : mal("hay un correo mal escrito.");
    }
    case "remitente":
      return CORREO.test(v) || (/^[^<>]{1,80} <([^<>]+)>$/.test(v) && CORREO.test(/<([^<>]+)>$/.exec(v)![1])) ? { valor: v } : mal("va como: Mi empresa <avisos@miempresa.com>.");
    default:
      return v.length >= 2 && v.length <= 160 ? { valor: v } : mal("escribe entre 2 y 160 letras.");
  }
}

/** Por dónde se reconoce de quién es un aviso que llega de afuera, y lo que no puede estar en dos espacios a la vez. */
export function rutaDe(servicio: ServicioConexion, cual: string, valores: Record<string, string>): { variable: string; ruta: string } | null {
  if (servicio.clave === "shopify") return { variable: `SHOPIFY_${cual}_DOMINIO`, ruta: `shopify:${valores[`SHOPIFY_${cual}_DOMINIO`]}` };
  if (servicio.clave === "whatsapp") return { variable: `D360_API_KEY_${cual}`, ruta: `whatsapp:${numeroSinUnoMexico(cual)}` };
  return null;
}
/** Un celular de México se escribe con o sin el «1» después del 52: es el mismo número. */
export const numeroSinUnoMexico = (digitos: string) => (/^521\d{10}$/.test(digitos) ? `52${digitos.slice(3)}` : digitos);

// ---------------------------------------------------------------------------------------------------------------------
// Tareas automáticas
// ---------------------------------------------------------------------------------------------------------------------
export interface TareaEspacio {
  clave: string;
  nombre: string;
  que: string;
  /** Las rutas de `/api/cron/` que corren con esta tarea. */
  crons: string[];
  /** Con cualquiera de estas conexiones ya sirve; sin ninguna, no hay nada que hacer. Vacío = trabaja con los datos del espacio. */
  necesita: string[];
}

export const TAREAS_ESPACIO: readonly TareaEspacio[] = [
  { clave: "shopify", nombre: "Tiendas Shopify", que: "Trae pedidos y reembolsos, pone las guías y revisa los SKU.", crons: ["shopify-ventas", "guias-shopify", "sku-shopify", "chats-icomfly", "presencia-icomfly"], necesita: ["shopify"] },
  { clave: "meta-ads", nombre: "Anuncios de Meta", que: "Lee las cuentas tres veces al día y analiza los videos.", crons: ["meta-ads"], necesita: ["meta-ads"] },
  { clave: "monday", nombre: "Monday", que: "Trae despachos, entregas y postventa.", crons: ["monday", "monday-seguido"], necesita: ["monday"] },
  { clave: "effi", nombre: "Effi", que: "Lee los artículos una vez al día.", crons: ["effi"], necesita: ["effi"] },
  { clave: "whatsapp", nombre: "Plantillas de WhatsApp", que: "Revisa si Meta aprobó o rechazó las plantillas.", crons: ["plantillas-whatsapp"], necesita: ["whatsapp"] },
  { clave: "crm-ia", nombre: "Tareas del CRM con IA", que: "Lee los chats y propone tareas.", crons: ["tareas-ia"], necesita: ["claude", "openai"] },
  { clave: "testing", nombre: "Testing Lab", que: "Sigue los tests y sus videos.", crons: ["testing"], necesita: ["meta-ads", "gemini"] },
  { clave: "generador-videos", nombre: "Generador de videos", que: "Recoge los videos que terminó Claude y empieza los que están en cola.", crons: ["generador-videos"], necesita: ["claude"] },
  { clave: "finanzas", nombre: "Finanzas del día", que: "Efectivo de repartidores, conciliación, cierre, proyección de caja, alertas, Dropi y los pagos por adelantado de los deliverys.", crons: ["efectivo-repartidores", "conciliacion", "cierre-mes", "proyeccion-caja", "alertas", "dropi-finanzas", "adelantos-delivery"], necesita: [] },
  { clave: "quickbooks", nombre: "QuickBooks", que: "Lee el plan de cuentas y los resultados.", crons: ["quickbooks"], necesita: [] },
  { clave: "avisos", nombre: "Avisos de inventario y compras", que: "Alertas de inventario, avisos diarios y el agente de compras.", crons: ["alertas-inventario", "notificaciones-diarias", "agente-compras"], necesita: [] },
  { clave: "informes", nombre: "Informes por correo", que: "Informe del mes, resumen de la semana y días festivos.", crons: ["informe-mensual", "resumen-semanal", "dias-festivos"], necesita: ["correo-gmail", "correo-resend"] },
  { clave: "bcv", nombre: "Tasa del BCV", que: "Lee la tasa oficial del dólar en Venezuela, para los precios en bolívares.", crons: ["bcv-tasa"], necesita: [] },
  { clave: "bancos", nombre: "Archivos de los bancos", que: "Guarda los archivos que llegan por correo y avisa si falta alguno.", crons: ["bancos"], necesita: [] },
  { clave: "respaldo", nombre: "Respaldo semanal", que: "Guarda una copia de los datos financieros.", crons: ["respaldo-finanzas"], necesita: [] },
];

export const tareaDeCron = (cron: string) => TAREAS_ESPACIO.find((t) => t.crons.includes(cron)) ?? null;
