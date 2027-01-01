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
export function SubirArchivos({ tiendas, soloPagos = false }: { tiendas: string[]; soloPagos?: boolean }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {!soloPagos && <Subir titulo="Prefactura de Servientrega" subir={subirPrefactura} />}
      <Subir titulo="Informe de pagos de Servientrega" subir={(f, avance) => subirPagos(f, avance, tiendas)} />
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
  let repetidas = 0;
  for (let i = 0; i < l.filas.length; i += LOTE) {
    const r: { error: string } | { cargaId: string; nuevas: number; repetidas: number } = await guardarPrefacturaRep(carga, f.name, l.filas.slice(i, i + LOTE)).catch(() => CORTADA);
    if ("error" in r) return r;
    carga = r.cargaId;
    nuevas += r.nuevas;
    repetidas += r.repetidas;
    avance(Math.min(i + LOTE, l.filas.length), l.filas.length);
  }
  return `${l.filas.length} cobros leídos, ${nuevas} nuevos${l.descartadas ? `, ${l.descartadas} filas sin guía o valor` : ""}.${repetidas ? ` ${repetidas} ${repetidas === 1 ? "guía ya venía cobrada" : "guías ya venían cobradas"} en otra prefactura: están en Envíos.` : ""}`;
}

/** Cada hoja con su informe (número y fecha): sin eso, el pago no se une con el depósito de RED VERDE PANAMA en Cobros de tiendas. */
async function subirPagos(f: File, avance: Avance, tiendas: string[]): Promise<string | { error: string }> {
  const { leerConciliacion } = await import("@/lib/importar/cargas/conciliacion");
  const todas = leerConciliacion(await f.arrayBuffer(), f.name)
    .map((h) => ({ informe: h.informe ?? null, cobros: h.cobros.filter((c) => c.fuente === "servientrega") }))
    .filter((h) => h.cobros.length);
  if (!todas.length) return { error: "No encontré pagos de Servientrega (columnas guía, consignación y valor recaudado)." };
  // La hoja con todos los clientes juntos repite las de cada tienda. Del más viejo al más nuevo: una guía repetida es del primero que la trajo.
  const propias = todas.filter((h) => !h.informe?.general);
  const hojas = (propias.length ? propias : todas).sort((a, b) => (a.informe?.fecha ?? "").localeCompare(b.informe?.fecha ?? ""));
  const total = hojas.reduce((t, h) => t + h.cobros.length, 0);
  let hechos = 0;
  let guardados = 0;
  let repetidas = 0;
  for (const h of hojas)
    for (let i = 0; i < h.cobros.length; i += LOTE) {
      // La de un cliente que no es de estas tiendas se guarda, pero no se cruza con su banco.
      const suya = h.informe?.fecha && !h.informe.general && tiendas.some((t) => h.informe!.cliente?.toLowerCase().includes(t.toLowerCase()));
      const lote = h.cobros.slice(i, i + LOTE);
      const r = await guardarPagosServientregaRep(f.name, lote, suya ? { numero: h.informe!.numero, fecha: h.informe!.fecha! } : null).catch(() => CORTADA);
      if ("error" in r) return r;
      guardados += r.guardados;
      repetidas += r.repetidas;
      hechos += lote.length;
      avance(hechos, total);
    }
  return `${guardados} pagos guardados${repetidas ? `, ${repetidas} ya venían en otro informe` : ""}. Para unirlos con el banco, pulsa «Cruzar» en Cobros de tiendas.`;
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
