// Cambios y reembolsos en los dos sentidos (10 dic 2026, pedido de Jhokser): las reglas puras para saber qué cambió en Monday y qué en el sistema.
// De cada solicitud se guarda lo último que se vio en Monday (`monday_valores.campos`, migración 1014). Si Monday ya no dice eso, alguien lo cambió
// allá y se trae; si dice lo mismo, manda lo del sistema (así no se devuelve lo que el propio sistema escribió). Con prueba.

import { createHash } from "node:crypto";
import { normalizar } from "../finanzas/clasificacion";
import { ESTADOS, etiquetaDe, grupoDe, NOTIFICAR } from "../postventa/reglas";
import { casoDeItem, extrasDeItem, montoDeTexto, taparDatos, type ItemPostventa } from "./postventa";

export const CAMPOS_SINCRONIZADOS = ["nombre", "grupo", "estado", "reembolso", "valor_envio", "fecha", "seguimiento", "notificar", "fecha_notificacion", "responsable", "cuenta"] as const;
export type CampoSincronizado = (typeof CAMPOS_SINCRONIZADOS)[number];
export type Valores = Partial<Record<CampoSincronizado, string | number | null>>;

/** Lo que se recuerda de cada solicitud frente a Monday. */
export interface BaseMonday {
  /** Lo último que se vio en Monday de cada campo. */
  campos?: Valores;
  /** Los archivos del sistema (`storage:…`) que ya se subieron allá. */
  enviados?: string[];
  /** Las actualizaciones que escribió el sistema allá: no se traen como si fueran de alguien. */
  propias?: string[];
  /** Lo que no llegó a Monday y hay que reintentar. */
  pendientes?: string[];
}

/** De la cuenta del reembolso solo se recuerda su huella: el dato bancario vive en `postventa_cuentas` y se borra al terminar. */
export const huella = (t: string | null | undefined): string | null => (t?.trim() ? createHash("sha256").update(t.replace(/\s+/g, " ").trim()).digest("hex").slice(0, 32) : null);

const corto = (v: unknown, n: number): string | null => {
  const t = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
  return t ? t.slice(0, n) : null;
};
const numero = (v: unknown): number | null => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100) / 100);
const dia = (v: unknown): string | null => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
const persona = (v: unknown): string | null => {
  const t = corto(v, 200);
  return t ? normalizar(t).replace(/\s+/g, " ").trim() : null;
};

/** Los valores de una solicitud del sistema, escritos como se leen de Monday (pura). `responsable` es el nombre de la persona encargada. */
export function valoresDeFila(fila: Record<string, unknown>, extra: { responsable: string | null; cuenta: string | null }): Valores {
  return {
    nombre: corto(taparDatos(String(fila.nombre ?? "")), 200),
    grupo: grupoDe(fila.grupo as string | null),
    estado: etiquetaDe(ESTADOS, fila.estado as string | null),
    reembolso: numero(fila.reembolso),
    valor_envio: numero(fila.valor_envio),
    fecha: dia(fila.fecha),
    seguimiento: corto(taparDatos(String(fila.seguimiento ?? "")), 300),
    notificar: etiquetaDe(NOTIFICAR, fila.notificar as string | null),
    fecha_notificacion: dia(fila.fecha_notificacion),
    responsable: persona(extra.responsable),
    cuenta: huella(extra.cuenta),
  };
}

/** Los valores de un ítem de Monday (pura). Los montos, solo los de las columnas: el del primer comentario no cambia al vaciar la columna. */
export function valoresDeItem(item: ItemPostventa): Valores {
  const caso = casoDeItem(item);
  const mas = extrasDeItem(item);
  return {
    nombre: caso.nombre,
    grupo: grupoDe(caso.grupo),
    estado: etiquetaDe(ESTADOS, caso.estado),
    reembolso: montoDeTexto(item.valorReembolso),
    valor_envio: montoDeTexto(item.valorEnvio),
    fecha: mas.fecha,
    seguimiento: mas.seguimiento,
    notificar: etiquetaDe(NOTIFICAR, mas.notificar),
    fecha_notificacion: mas.fecha_notificacion,
    responsable: persona(item.otras?.responsable),
    cuenta: huella(item.otras?.cuenta),
  };
}

const vacio = (v: unknown) => v === null || v === undefined || v === "";
const igual = (a: unknown, b: unknown) => (vacio(a) ? vacio(b) : !vacio(b) && String(a) === String(b));

/**
 * Qué traer de Monday y qué mandar (pura). `mondayDespues`: Monday cambió después de la última edición en el sistema (solo se usa para lo que todavía
 * no tiene recuerdo). `enviar` solo sale la primera vez, para poner al día lo que se cambió en el sistema antes de que se mandara a Monday.
 */
export function fusion(
  sistema: Valores,
  base: Valores | null | undefined,
  monday: Valores,
  ctx: { mondayDespues: boolean; delSistema: boolean },
): { aplicar: CampoSincronizado[]; enviar: CampoSincronizado[] } {
  const aplicar: CampoSincronizado[] = [];
  const enviar: CampoSincronizado[] = [];
  for (const c of CAMPOS_SINCRONIZADOS) {
    if (!(c in monday) || igual(monday[c], sistema[c])) continue;
    if (base && c in base) {
      if (!igual(monday[c], base[c])) aplicar.push(c);
      continue;
    }
    if (ctx.mondayDespues) {
      if (!vacio(monday[c])) aplicar.push(c);
    } else if (!base && !vacio(sistema[c]) && (ctx.delSistema || c !== "reembolso")) {
      // En una venida de Monday, el monto del reembolso sale de leer el comentario: no se escribe allá por adivinado.
      enviar.push(c);
    }
  }
  return { aplicar, enviar };
}

/** El nombre con que se sube a Monday un archivo del sistema: lleva el mismo código para reconocerlo al leerlo de vuelta (pura). */
export function nombreArchivo(ruta: string, comprobante: string | null | undefined): string {
  const archivo = ruta.replace(/^storage:/, "").split("/").pop() ?? "archivo";
  return `${ruta === comprobante ? "comprobante" : "adjunto"}-${archivo}`;
}

/** Los archivos de Monday que el sistema todavía no tiene: ni su enlace ni uno que subió él mismo (pura). */
export function archivosNuevos(deMonday: string[], enSistema: string[]): string[] {
  const propios = enSistema.filter((a) => a.startsWith("storage:")).map((a) => (a.split("/").pop() ?? "").split(".")[0]).filter(Boolean);
  return deMonday.filter((u) => !enSistema.includes(u) && !propios.some((p) => u.includes(p)));
}
