// Envíos Delivery › Fallidos (30 dic 2026): los fallidos por día y por delivery, con cuántas fotos tienen y si ya se aprobaron. Puro.

import type { FilaTablero } from "./datos";
import type { RevisionFallido } from "./control-envios";
import { nombreRepartidor } from "./panel-repartidor";

export interface FallidoVista {
  itemId: string;
  numero: string;
  tienda: string | null;
  comentario: string | null;
  fotos: number;
  revision: RevisionFallido | null;
  motivo: string | null;
  por: string | null;
}
export interface DiaFallidos {
  dia: string;
  deliverys: { nombre: string; fallidos: FallidoVista[] }[];
  sinFotos: number;
}
interface Revisado {
  revision: RevisionFallido | null;
  motivo: string | null;
  por: string | null;
}

/** Del día más nuevo al más viejo; en cada delivery, primero los que no tienen foto. */
export function fallidosPorDia(filas: readonly Pick<FilaTablero, "itemId" | "numero" | "tienda" | "comentario" | "comprobantes" | "estado" | "courier" | "dia">[], revisiones: ReadonlyMap<string, Revisado> | null): DiaFallidos[] {
  const dias = new Map<string, Map<string, { nombre: string; fallidos: FallidoVista[] }>>();
  for (const f of filas) {
    if ((f.estado ?? "").trim().toUpperCase() !== "FALLIDO" || !f.dia) continue;
    const delDia = dias.get(f.dia) ?? new Map<string, { nombre: string; fallidos: FallidoVista[] }>();
    dias.set(f.dia, delDia);
    const clave = nombreRepartidor(f.courier);
    const d = delDia.get(clave) ?? { nombre: (f.courier ?? "").replace(/\s+/g, " ").trim() || "Sin delivery", fallidos: [] };
    delDia.set(clave, d);
    const r = revisiones?.get(f.itemId);
    d.fallidos.push({ itemId: f.itemId, numero: (f.numero ?? "").replace(/^#/, ""), tienda: f.tienda, comentario: f.comentario, fotos: f.comprobantes, revision: r?.revision ?? null, motivo: r?.motivo ?? null, por: r?.por ?? null });
  }
  return [...dias]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([dia, m]) => {
      const deliverys = [...m.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
      for (const d of deliverys) d.fallidos.sort((a, b) => Number(a.fotos > 0) - Number(b.fotos > 0) || a.numero.localeCompare(b.numero, "es", { numeric: true }));
      return { dia, deliverys, sinFotos: deliverys.reduce((t, d) => t + d.fallidos.filter((x) => !x.fotos).length, 0) };
    });
}
