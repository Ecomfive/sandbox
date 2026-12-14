"use server";

import { revalidatePath } from "next/cache";
import { requireModuloEscritura } from "@/lib/auth";
import { getPaisActual } from "@/lib/pais";
import { leerTestsEnMeta, type ResumenLectura } from "@/lib/productos-test/leer-meta";
import { createServiceClient } from "@/lib/supabase/server";

/** «Leer ahora»: lee de Meta los tests en curso del país, sin esperar la próxima pasada automática (cada 15 minutos). */
export async function leerTestsAhora(): Promise<ResumenLectura> {
  await requireModuloEscritura("productos-test");
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const resumen = await leerTestsEnMeta(supabase, { paisId: pais.id, limiteMs: 50_000 });
  revalidatePath("/productos-test", "layout");
  return resumen;
}

const tope = (v: FormDataEntryValue | null, decimales: boolean): number | null => {
  const t = String(v ?? "").trim().replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000) throw new Error("El tope tiene que ser un número positivo.");
  return decimales ? Math.round(n * 100) / 100 : Math.round(n);
};

/** El cupo del mes del país: máximo de tests y de gasto. En blanco = sin tope. */
export async function guardarTopeTesting(formData: FormData): Promise<void> {
  const usuario = await requireModuloEscritura("productos-test");
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const { error } = await supabase.from("testing_topes").upsert({
    pais_id: pais.id,
    tests_mes: tope(formData.get("tests_mes"), false),
    gasto_mes: tope(formData.get("gasto_mes"), true),
    actualizado_por: usuario.id,
    actualizado_por_nombre: usuario.nombre,
    actualizado_en: new Date().toISOString(),
  });
  if (error) throw new Error(/testing_topes/.test(error.message) ? "Falta correr la migración 1019 para guardar el cupo." : error.message);
  revalidatePath("/productos-test", "layout");
}
