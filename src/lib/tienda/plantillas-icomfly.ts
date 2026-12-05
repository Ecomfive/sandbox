// Lógica pura para crear borradores de plantillas de WhatsApp en iComfly, enviarlas a aprobación de Meta
// y consultar sus estados (`APPROVED`, `PENDING`, `REJECTED`). Sin red ni base; con prueba unitaria.

import type { HerramientaConEsquema } from "./flujos-chat";

export type CategoriaPlantilla = "UTILITY" | "MARKETING" | "AUTHENTICATION";
export type EncabezadoPlantilla = "ninguno" | "texto" | "imagen" | "video" | "documento" | "ubicacion";
export type TipoBotonPlantilla = "quick_reply" | "url" | "phone" | "copy_code";

export interface BotonPlantilla {
  tipo: TipoBotonPlantilla;
  texto: string;
  valor?: string;
}

export interface DatosNuevaPlantilla {
  nombre: string;
  categoria: CategoriaPlantilla;
  idioma: string;
  encabezadoTipo: EncabezadoPlantilla;
  encabezadoTexto?: string;
  encabezadoMediaUrl?: string;
  cuerpo: string;
  pie?: string;
  botones?: BotonPlantilla[];
}

export interface BorradorPlantilla {
  id: string | null;
  nombre: string;
  idioma: string;
  categoria: string;
  estado: "DRAFT" | "PENDING" | "APPROVED" | "REJECTED" | string;
  motivoRechazo: string | null;
  cuerpo: string;
  encabezadoTipo: string | null;
}

type Propiedad = { type?: unknown; enum?: unknown[]; description?: unknown };

function propiedades(h: HerramientaConEsquema): Record<string, Propiedad> {
  const s = h.inputSchema as { properties?: Record<string, Propiedad> } | null | undefined;
  return s && typeof s === "object" && s.properties && typeof s.properties === "object" ? s.properties : {};
}

export function validarDatosPlantilla(p: DatosNuevaPlantilla): string | null {
  const nombre = p.nombre.trim();
  if (!/^[a-z0-9_]{1,512}$/.test(nombre)) {
    return "El nombre solo puede llevar letras minúsculas, números y guion bajo (_).";
  }
  const cuerpo = p.cuerpo.trim();
  if (!cuerpo) return "Escribe el cuerpo del mensaje de la plantilla.";
  if (cuerpo.length > 1024) return "El cuerpo de la plantilla no puede pasar de 1,024 caracteres.";
  if (p.encabezadoTipo === "texto") {
    const ht = (p.encabezadoTexto ?? "").trim();
    if (!ht) return "Escribe el texto del encabezado o elige «Ninguno».";
    if (ht.length > 60) return "El encabezado de texto no puede pasar de 60 caracteres.";
  }
  if ((p.encabezadoTipo === "imagen" || p.encabezadoTipo === "video" || p.encabezadoTipo === "documento") && !/^https?:\/\//i.test((p.encabezadoMediaUrl ?? "").trim())) {
    return "Sube primero el archivo multimedia del encabezado.";
  }
  if ((p.pie ?? "").trim().length > 60) return "El pie de página no puede pasar de 60 caracteres.";
  const botones = p.botones ?? [];
  if (botones.length > 10) return "WhatsApp admite como máximo 10 botones por plantilla.";
  for (const b of botones) {
    if (!b.texto.trim()) return "Cada botón debe tener su texto.";
    if (b.texto.trim().length > 25) return "El texto de cada botón no puede pasar de 25 caracteres.";
    if (b.tipo !== "quick_reply" && !(b.valor ?? "").trim()) {
      return "Completa el enlace, teléfono o código del botón.";
    }
  }
  return null;
}

/** Busca una herramienta de plantillas en la lista del conector de la tienda. */
export function herramientaPlantilla(herramientas: HerramientaConEsquema[], nombre: string): HerramientaConEsquema | null {
  return herramientas.find((h) => h.name === nombre) ?? null;
}

const elegirEnum = (prop: Propiedad | undefined, preferidos: string[]): string => {
  if (Array.isArray(prop?.enum) && prop.enum.length) {
    const textos = prop.enum.map((v) => String(v));
    for (const p of preferidos) {
      const m = textos.find((t) => t.toLowerCase() === p.toLowerCase());
      if (m) return m;
    }
  }
  return preferidos[0];
};

const SINONIMOS_ENCABEZADO: Record<EncabezadoPlantilla, string[]> = {
  ninguno: ["none", "ninguno", "NONE"],
  texto: ["text", "texto", "TEXT"],
  imagen: ["image", "imagen", "IMAGE"],
  video: ["video", "VIDEO"],
  documento: ["document", "documento", "DOCUMENT"],
  ubicacion: ["location", "ubicacion", "LOCATION"],
};

const SINONIMOS_CATEGORIA: Record<CategoriaPlantilla, string[]> = {
  UTILITY: ["UTILITY", "utility", "utilidad"],
  MARKETING: ["MARKETING", "marketing"],
  AUTHENTICATION: ["AUTHENTICATION", "authentication", "autenticacion"],
};

/** Construye los argumentos para `crear_borrador_plantilla_whatsapp` respetando el `inputSchema` del conector. */
export function armarLlamadaCrearPlantilla(
  h: HerramientaConEsquema,
  p: DatosNuevaPlantilla,
): { args: Record<string, unknown> } | { error: string } {
  const err = validarDatosPlantilla(p);
  if (err) return { error: err };
  const props = propiedades(h);
  const llave = (opciones: string[]) => opciones.find((k) => k in props);
  const args: Record<string, unknown> = {};

  const kNombre = llave(["name", "nombre", "template_name"]);
  if (!kNombre) return { error: "iComfly no indica el campo de nombre para crear la plantilla." };
  args[kNombre] = p.nombre.trim();

  const kCat = llave(["category", "categoria"]);
  if (kCat) args[kCat] = elegirEnum(props[kCat], SINONIMOS_CATEGORIA[p.categoria]);

  const kIdioma = llave(["language", "idioma", "lang"]);
  if (kIdioma) args[kIdioma] = p.idioma.trim() || "es";

  const kCuerpo = llave(["body", "cuerpo", "body_text", "texto", "content", "mensaje"]);
  if (kCuerpo) args[kCuerpo] = p.cuerpo.trim();

  const kHeaderTipo = llave(["header_tipo", "header_type", "tipo_encabezado", "header_format", "encabezado_tipo"]);
  if (kHeaderTipo) {
    args[kHeaderTipo] =
      p.encabezadoTipo === "ninguno"
        ? elegirEnum(props[kHeaderTipo], ["none", "NONE", "ninguno"])
        : elegirEnum(props[kHeaderTipo], SINONIMOS_ENCABEZADO[p.encabezadoTipo]);
  }
  const kHeaderTexto = llave(["header_texto", "header_text", "texto_encabezado", "encabezado_texto", "header"]);
  if (kHeaderTexto && p.encabezadoTipo === "texto" && (p.encabezadoTexto ?? "").trim()) {
    args[kHeaderTexto] = p.encabezadoTexto!.trim();
  }
  const kMediaUrl = llave(["header_media_url", "media_url", "header_url", "encabezado_media_url"]);
  if (
    kMediaUrl &&
    (p.encabezadoTipo === "imagen" || p.encabezadoTipo === "video" || p.encabezadoTipo === "documento") &&
    (p.encabezadoMediaUrl ?? "").trim()
  ) {
    args[kMediaUrl] = p.encabezadoMediaUrl!.trim();
  }

  const kPie = llave(["footer", "pie", "footer_text", "pie_pagina"]);
  if (kPie && (p.pie ?? "").trim()) args[kPie] = p.pie!.trim();

  const kBotones = llave(["buttons", "botones"]);
  if (kBotones && p.botones?.length) {
    const itemsProps =
      (props[kBotones] as { items?: { properties?: Record<string, unknown> } } | undefined)?.items?.properties ?? {};
    const usaEspanol = "tipo" in itemsProps || "texto" in itemsProps || kBotones === "botones";
    args[kBotones] = p.botones.map((b) => {
      const tipoValor =
        b.tipo === "quick_reply"
          ? "QUICK_REPLY"
          : b.tipo === "url"
            ? "URL"
            : b.tipo === "phone"
              ? "PHONE_NUMBER"
              : "COPY_CODE";
      if (usaEspanol) {
        return {
          tipo: tipoValor,
          texto: b.texto.trim(),
          ...(b.tipo === "url" ? { url: (b.valor ?? "").trim() } : {}),
          ...(b.tipo === "phone" ? { telefono: (b.valor ?? "").trim() } : {}),
          ...(b.tipo === "copy_code" ? { ejemplo: (b.valor ?? "").trim() } : {}),
        };
      }
      return {
        type: tipoValor,
        text: b.texto.trim(),
        ...(b.tipo === "url" ? { url: (b.valor ?? "").trim() } : {}),
        ...(b.tipo === "phone" ? { phone_number: (b.valor ?? "").trim() } : {}),
        ...(b.tipo === "copy_code" ? { example: (b.valor ?? "").trim() } : {}),
      };
    });
  }

  // Si el esquema espera `components` estilo Meta API y no trajo `body` suelto.
  if ("components" in props && !kCuerpo) {
    const comps: Record<string, unknown>[] = [];
    if (p.encabezadoTipo === "texto" && (p.encabezadoTexto ?? "").trim()) {
      comps.push({ type: "HEADER", format: "TEXT", text: p.encabezadoTexto!.trim() });
    }
    comps.push({ type: "BODY", text: p.cuerpo.trim() });
    if ((p.pie ?? "").trim()) comps.push({ type: "FOOTER", text: p.pie!.trim() });
    if (p.botones?.length) {
      comps.push({
        type: "BUTTONS",
        buttons: p.botones.map((b) => ({
          type: b.tipo === "quick_reply" ? "QUICK_REPLY" : b.tipo === "url" ? "URL" : b.tipo === "phone" ? "PHONE_NUMBER" : "COPY_CODE",
          text: b.texto.trim(),
          ...(b.tipo === "url" ? { url: (b.valor ?? "").trim() } : {}),
          ...(b.tipo === "phone" ? { phone_number: (b.valor ?? "").trim() } : {}),
          ...(b.tipo === "copy_code" ? { example: (b.valor ?? "").trim() } : {}),
        })),
      });
    }
    args.components = comps;
  }

  const vars = Array.from(p.cuerpo.matchAll(/\{\{(\d+)\}\}/g)).map((m) => `ejemplo_${m[1]}`);
  const kEjemplos = llave(["body_examples", "examples", "ejemplos", "sample_values", "variables_ejemplo"]);
  if (kEjemplos && vars.length) args[kEjemplos] = vars;

  const kConfirmar = llave(["confirmar", "confirm", "confirmed", "confirmacion"]);
  if (kConfirmar && props[kConfirmar]?.type === "boolean") args[kConfirmar] = true;

  return { args };
}

const LLAVES_ID = [
  "id",
  "borrador_id",
  "draft_id",
  "template_id",
  "plantilla_id",
  "borradorId",
  "draftId",
  "templateId",
  "plantillaId",
  "whatsapp_template_id",
];

/** Extrae un mensaje de error si la herramienta MCP lo devolvió dentro del JSON sin marcar `isError`. */
export function extraerErrorHerramienta(datos: unknown): string | null {
  if (!datos) return null;
  if (typeof datos === "string") {
    return /^(error|no se pudo|fall[oó]|inv[aá]lid|rechaz)/i.test(datos.trim()) ? datos.trim().slice(0, 300) : null;
  }
  if (typeof datos !== "object" || Array.isArray(datos)) return null;
  const o = datos as Record<string, unknown>;
  if (Array.isArray(o.errores) && o.errores.length) {
    return o.errores.map((e) => String(e)).join(" · ").slice(0, 300);
  }
  if (o.ok === false || o.success === false || o.valida === false || o.creada === false || o.guardada === false || o.enviada === false || o.error) {
    const msg = o.error ?? o.message ?? o.mensaje ?? o.detalle ?? o.detail ?? o.motivo;
    if (typeof msg === "string" && msg.trim()) return msg.trim().slice(0, 300);
    return "iComfly rechazó la operación.";
  }
  return null;
}

/** Busca el identificador numérico o de texto en cualquier forma de respuesta de iComfly. */
export function extraerIdPlantilla(datos: unknown): string | null {
  if (!datos || typeof datos !== "object") return null;
  const contenedores: Record<string, unknown>[] = [datos as Record<string, unknown>];
  for (const sub of ["borrador", "draft", "template", "plantilla", "data", "resultado", "result"]) {
    const val = (datos as Record<string, unknown>)[sub];
    if (val && typeof val === "object" && !Array.isArray(val)) {
      contenedores.push(val as Record<string, unknown>);
    }
  }
  for (const c of contenedores) {
    for (const k of LLAVES_ID) {
      if (c[k] != null && String(c[k]).trim()) return String(c[k]).trim();
    }
  }
  return null;
}

/** Construye los argumentos para `enviar_plantilla_a_aprobacion`. */
export function armarLlamadaEnviarAprobacion(
  h: HerramientaConEsquema,
  p: { id?: string | null; nombre: string; idioma: string },
): { args: Record<string, unknown> } | { error: string } {
  const props = propiedades(h);
  const llave = (opciones: string[]) => opciones.find((k) => k in props);
  const args: Record<string, unknown> = {};

  const kId =
    llave(LLAVES_ID) ??
    Object.keys(props).find((k) => /id$/i.test(k) && !/(tienda|cuenta|waba|account|store)_?id/i.test(k));
  const kNombre = llave(["name", "nombre", "template_name"]);
  if (kId && p.id) args[kId] = Number.isFinite(Number(p.id)) ? Number(p.id) : p.id;
  if (kNombre) args[kNombre] = p.nombre;
  if (!Object.keys(args).length) {
    const campos = Object.keys(props).join(", ") || "sin campos";
    return {
      error: `iComfly no indica qué identificador usar para enviar la plantilla a aprobación (espera: ${campos}; id recibido: ${p.id ?? "ninguno"}).`,
    };
  }
  const kIdioma = llave(["language", "idioma", "lang"]);
  if (kIdioma) args[kIdioma] = p.idioma || "es";
  const kConfirmar = llave(["confirmar", "confirm", "confirmed", "confirmacion"]);
  if (kConfirmar && props[kConfirmar]?.type === "boolean") args[kConfirmar] = true;
  return { args };
}

/** Extrae listas de borradores o estados de plantillas de la respuesta de iComfly. */
export function normalizarListaPlantillasEstado(datos: unknown): BorradorPlantilla[] {
  const d = datos as Record<string, unknown> | unknown[] | null;
  let cruda: unknown[] = [];
  if (Array.isArray(d)) {
    cruda = d;
  } else if (d && typeof d === "object") {
    for (const k of ["borradores", "plantillas", "templates", "drafts", "data", "items", "results", "resultado"]) {
      if (Array.isArray(d[k])) {
        cruda = d[k] as unknown[];
        break;
      }
    }
    if (!cruda.length) {
      const primerArreglo = Object.values(d).find((v) => Array.isArray(v));
      if (Array.isArray(primerArreglo)) cruda = primerArreglo;
    }
  }
  return (cruda as Record<string, unknown>[]).map((x) => {
    const idCrudo = x.id ?? x.borrador_id ?? x.draft_id ?? x.template_id ?? x.plantilla_id ?? x.borradorId ?? x.draftId;
    return {
      id: idCrudo != null ? String(idCrudo) : null,
      nombre: String(x.name ?? x.nombre ?? x.template_name ?? ""),
      idioma: String(x.language ?? x.idioma ?? "es"),
      categoria: String(x.category ?? x.categoria ?? "UTILITY"),
      estado: String(x.status ?? x.estado ?? "DRAFT").toUpperCase(),
      motivoRechazo: (x.rejected_reason ?? x.motivo_rechazo ?? x.rejection_reason ?? x.reason ?? null)
        ? String(x.rejected_reason ?? x.motivo_rechazo ?? x.rejection_reason ?? x.reason)
        : null,
      cuerpo: String(x.body ?? x.cuerpo ?? x.body_text ?? ""),
      encabezadoTipo: (x.header_type ?? x.tipo_encabezado ?? null) ? String(x.header_type ?? x.tipo_encabezado) : null,
    };
  }).filter((x) => x.nombre);
}
