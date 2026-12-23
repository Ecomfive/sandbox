"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { labelClass } from "@/components/ui/field";
import { ProgresoCarga } from "@/components/ui/progreso-carga";
import { guardarPagosServientregaRep, guardarPrefacturaRep } from "../actions";

const LOTE = 500;
type Estado = { tipo: "listo" | "error"; texto: string } | { tipo: "cargando"; hechos: number; total: number } | null;
const CORTADA = { error: "Se cortó la conexión. Puedes subir el mismo archivo otra vez: no se duplica." };

/** El único lugar donde se suben la prefactura y el informe de pagos de Servientrega: de aquí van a Envíos y a Cobros. */
export function SubirArchivos() {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Subir titulo="Prefactura de Servientrega" subir={subirPrefactura} />
      <Subir titulo="Informe de pagos de Servientrega" subir={subirPagos} />
    </div>
  );
}

type Avance = (hechos: number, total: number) => void;

async function subirPrefactura(f: File, avance: Avance): Promise<string | { error: string }> {
  const { leerArchivoPrefactura } = await import("@/lib/importar/cargas/prefactura");
  const l = leerArchivoPrefactura(await f.arrayBuffer());
  if (!l) return { error: "No encontré las columnas de guía y valor. ¿Es la prefactura de Servientrega?" };
  let carga: string | null = null;
  let nuevas = 0;
  for (let i = 0; i < l.filas.length; i += LOTE) {
    const r: { error: string } | { cargaId: string; nuevas: number } = await guardarPrefacturaRep(carga, f.name, l.filas.slice(i, i + LOTE)).catch(() => CORTADA);
    if ("error" in r) return r;
    carga = r.cargaId;
    nuevas += r.nuevas;
    avance(Math.min(i + LOTE, l.filas.length), l.filas.length);
  }
  return `${l.filas.length} cobros leídos, ${nuevas} nuevos${l.descartadas ? `, ${l.descartadas} filas sin guía o valor` : ""}.`;
}

async function subirPagos(f: File, avance: Avance): Promise<string | { error: string }> {
  const { leerConciliacion } = await import("@/lib/importar/cargas/conciliacion");
  const cobros = leerConciliacion(await f.arrayBuffer(), f.name).flatMap((h) => h.cobros.filter((c) => c.fuente === "servientrega"));
  if (!cobros.length) return { error: "No encontré pagos de Servientrega (columnas guía, consignación y valor recaudado)." };
  let guardados = 0;
  for (let i = 0; i < cobros.length; i += LOTE) {
    const r = await guardarPagosServientregaRep(f.name, cobros.slice(i, i + LOTE)).catch(() => CORTADA);
    if ("error" in r) return r;
    guardados += r.guardados;
    avance(Math.min(i + LOTE, cobros.length), cobros.length);
  }
  return `${guardados} pagos guardados.`;
}

function Subir({ titulo, subir }: { titulo: string; subir: (f: File, avance: Avance) => Promise<string | { error: string }> }) {
  const router = useRouter();
  const [estado, setEstado] = useState<Estado>(null);
  async function alElegir(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (f.size > 30 * 1024 * 1024) return setEstado({ tipo: "error", texto: "El archivo pasa de 30 MB." });
    setEstado({ tipo: "cargando", hechos: 0, total: 1 });
    try {
      const r = await subir(f, (hechos, total) => setEstado({ tipo: "cargando", hechos, total }));
      setEstado(typeof r === "string" ? { tipo: "listo", texto: r } : { tipo: "error", texto: r.error });
      router.refresh();
    } catch {
      setEstado({ tipo: "error", texto: "No pude leer el archivo. ¿Es un Excel (.xlsx) o un CSV?" });
    }
  }
  const cargando = estado?.tipo === "cargando";
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
      <label className="flex flex-col gap-2">
        <span className={labelClass}>{titulo}</span>
        <input type="file" accept=".xlsx,.xls,.csv" disabled={cargando} onChange={alElegir} className="text-sm file:mr-3 file:min-h-10 file:rounded-md file:border file:border-solid file:border-border-control file:bg-card file:px-3 file:font-medium" />
      </label>
      {cargando && <ProgresoCarga mensaje={estado.hechos ? `Guardando ${estado.hechos} de ${estado.total}…` : "Leyendo el archivo…"} />}
      {estado && estado.tipo !== "cargando" && (
        <p role={estado.tipo === "error" ? "alert" : "status"} className={`m-0 text-sm ${estado.tipo === "error" ? "text-destructive" : ""}`}>
          {estado.texto}
        </p>
      )}
    </div>
  );
}
