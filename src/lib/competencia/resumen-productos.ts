// «Se vende en» (22 dic 2026, pedido de Hernán, migración 1100): por cada producto y país, cuántos productos de la competencia son el mismo o parecidos, en qué
// plataformas y de qué proveedores. Sale de los catálogos que ya se leen y de la palabra clave de cada producto; se recalcula cuando se lee un catálogo o cambia una
// palabra clave. La parte que calcula no necesita base ni React (con prueba); `recalcularResumenCompetencia` es la que lee y guarda.

import type { SupabaseClient } from "@supabase/supabase-js";
import { certezaIgual } from "@/lib/competencia/certeza";
import { coincideFichas, fichas, leerClaves, type Plataforma } from "@/lib/competencia/donde-se-vende";
import { traerTodasConError } from "@/lib/supabase/paginar";

export interface ProductoParaResumen {
  id: string;
  nombre: string;
  palabrasClave: string | null;
  huella: string | null;
}

export interface CompetidorParaResumen {
  plataforma: Plataforma;
  paisId: string;
  proveedor: string;
  nombre: string;
  huella: string | null;
}

export interface ResumenPais {
  paisId: string;
  mismos: number;
  parecidos: number;
  plataformas: Plataforma[];
  /** Hasta 5, los que venden «el mismo» primero. */
  proveedores: string[];
}

const MAX_PROVEEDORES = 5;

/**
 * El resumen de cada producto por país. Un competidor es «el mismo» si su nombre (o su foto) es el del producto; «parecido» si solo coincide con la palabra clave.
 * Sin palabra clave no se cuenta nada: por eso todo producto debe tener una (la automática sale de su nombre, clave-automatica.ts).
 */
export function calcularResumen(productos: ProductoParaResumen[], competidores: CompetidorParaResumen[]): Map<string, ResumenPais[]> {
  const preparados = competidores.map((c) => ({ ...c, fichas: new Set(fichas(c.nombre)) }));
  const salida = new Map<string, ResumenPais[]>();
  for (const p of productos) {
    const claves = leerClaves(p.palabrasClave);
    const porPais = new Map<string, { mismos: number; parecidos: number; plataformas: Set<Plataforma>; mism: Map<string, number>; par: Map<string, number> }>();
    for (const c of preparados) {
      const porClave = claves.claves.length > 0 && coincideFichas(c.fichas, claves);
      // Solo se compara en detalle lo que la palabra clave ya acercó.
      const mismo = porClave ? certezaIgual({ nombre: p.nombre, huella: p.huella }, { nombre: c.nombre, huella: c.huella }, "nombre") === "exacto" : false;
      if (!porClave) continue;
      const x = porPais.get(c.paisId) ?? { mismos: 0, parecidos: 0, plataformas: new Set<Plataforma>(), mism: new Map<string, number>(), par: new Map<string, number>() };
      if (mismo) {
        x.mismos++;
        x.mism.set(c.proveedor, (x.mism.get(c.proveedor) ?? 0) + 1);
      } else {
        x.parecidos++;
        x.par.set(c.proveedor, (x.par.get(c.proveedor) ?? 0) + 1);
      }
      x.plataformas.add(c.plataforma);
      porPais.set(c.paisId, x);
    }
    if (!porPais.size) continue;
    const orden = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([n]) => n);
    salida.set(
      p.id,
      [...porPais].map(([paisId, x]) => ({
        paisId,
        mismos: x.mismos,
        parecidos: x.parecidos,
        plataformas: [...x.plataformas].sort(),
        proveedores: [...new Set([...orden(x.mism), ...orden(x.par)])].slice(0, MAX_PROVEEDORES),
      })),
    );
  }
  return salida;
}

const TABLAS: Record<Plataforma, string | null> = {
  dropi: "competencia_productos",
  drop: "drop_competencia_productos",
  effi: "effi_competencia_productos",
  dunamixfy: "dunamixfy_competencia_productos",
  droplatam: "droplatam_competencia_productos",
  dropanas: null,
};

/**
 * Recalcula el resumen de los productos dados (o de todos los que no son combo) y lo guarda. Nunca lanza: el resumen es una ayuda y no debe detener una lectura
 * de catálogo ni un cambio de palabra clave; devuelve cuántos productos quedaron con competencia, o `null` si no pudo (por ejemplo, falta la migración 1100).
 */
export async function recalcularResumenCompetencia(supabase: SupabaseClient, skuIds?: string[]): Promise<number | null> {
  try {
    const productos: ProductoParaResumen[] = [];
    const filas = await traerTodasConError<{ id: string; nombre: string; palabras_clave: string | null; foto_huella: string | null }>((a, b) => {
      const q = supabase.from("skus_maestros").select("id, nombre, palabras_clave, foto_huella").neq("tipo", "combo").order("id").range(a, b);
      return skuIds ? q.in("id", skuIds) : q;
    });
    if (filas.error) return null;
    for (const f of filas.data ?? []) productos.push({ id: f.id, nombre: f.nombre, palabrasClave: f.palabras_clave, huella: f.foto_huella });

    const competidores: CompetidorParaResumen[] = [];
    for (const [plataforma, tabla] of Object.entries(TABLAS) as [Plataforma, string | null][]) {
      if (!tabla) continue;
      const r = await traerTodasConError<{ pais_id: string; proveedor_nombre: string | null; nombre: string; foto_huella: string | null }>((a, b) =>
        supabase.from(tabla).select("pais_id, proveedor_nombre, nombre, foto_huella").eq("estado", "activo").eq("es_nuestro", false).order("id").range(a, b),
      );
      if (r.error) continue;
      for (const f of r.data ?? []) competidores.push({ plataforma, paisId: f.pais_id, proveedor: f.proveedor_nombre ?? "—", nombre: f.nombre, huella: f.foto_huella });
    }

    const resumen = calcularResumen(productos, competidores);
    const ids = productos.map((p) => p.id);
    // Se borra lo anterior de estos productos y se escribe lo nuevo: un producto que ya no tiene competencia no queda con un dato viejo.
    for (let i = 0; i < ids.length; i += 200) {
      const { error } = await supabase.from("producto_competencia").delete().in("sku_maestro_id", ids.slice(i, i + 200));
      if (error) return null;
    }
    const ahora = new Date().toISOString();
    const nuevas = [...resumen].flatMap(([sku, paises]) =>
      paises.map((p) => ({ sku_maestro_id: sku, pais_id: p.paisId, mismos: p.mismos, parecidos: p.parecidos, plataformas: p.plataformas, proveedores: p.proveedores, actualizado_en: ahora })),
    );
    for (let i = 0; i < nuevas.length; i += 500) {
      const { error } = await supabase.from("producto_competencia").insert(nuevas.slice(i, i + 500));
      if (error) return null;
    }
    return resumen.size;
  } catch {
    return null;
  }
}

