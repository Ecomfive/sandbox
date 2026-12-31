"use client";

import { ComparacionImportacion } from "@/components/importar/comparacion-importacion";
import { compararConciliacion } from "@/lib/importar/cargas/comparar";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { anilloFoco, fieldClass, fieldClassSm, labelClass } from "@/components/ui/field";
import { ProgresoCarga } from "@/components/ui/progreso-carga";
import { fechaCorta } from "@/lib/af4/fecha";
import { cuentaSugerida, type FormatoHoja, type HojaLeida } from "@/lib/conciliacion/leer-excel";
import { cargarConciliacion, esExtracto, leerConciliacion } from "@/lib/importar/cargas/conciliacion";
import { hojasDesde } from "@/lib/conciliacion/desde-fecha";
import { dinero, entero } from "@/lib/af4/formato";
import { supabase } from "@/lib/supabase/client";
import { crearCuentaConciliacion, leerExtractoPdf, prepararSubidaExtractoPdf } from "./actions";
const MAX_BYTES = 30 * 1024 * 1024;

const ETIQUETA_FORMATO: Record<FormatoHoja, string> = {
  banco_general: "Extracto Banco General",
  bac: "Extracto BAC",
  generico: "Extracto",
  yappy: "Cobros Yappy",
  mipos: "Cobros MiPOS",
  servientrega: "Guías Servientrega",
};

/** Los reportes no son de una cuenta del banco: cada cobro se ve en Cobros de tiendas con este nombre en «Cuenta». */
const REPORTE_DE: Partial<Record<FormatoHoja, string>> = { yappy: "Yappy", mipos: "MiPOS", servientrega: "Servientrega" };

type Paso =
  | { tipo: "elegir" }
  | { tipo: "leyendo" }
  | { tipo: "revisar" }
  | { tipo: "cargando"; hechos: number; total: number; mensaje: string }
  | { tipo: "listo"; auto: number; sugeridas: number; pendientes: number; rechazados: number; nuevas: number }
  | { tipo: "error"; mensaje: string };

const rango = (fechas: string[]) => {
  if (!fechas.length) return "—";
  const orden = [...fechas].sort();
  return `${fechaCorta(orden[0])} a ${fechaCorta(orden[orden.length - 1])}`;
};

type CuentaImportar = { id: string; nombre: string; clase?: string };

/** «BAC Oceans 1234 (tarjeta)»: una tarjeta de crédito se distingue de la cuenta del mismo banco. */
const nombreCuenta = (c: CuentaImportar) => (c.clase === "tarjeta" ? `${c.nombre} (tarjeta)` : c.nombre);

/** Agregar una cuenta o tarjeta que todavía no está en la lista (9 dic 2026, pedido de María José: las tarjetas de crédito). */
function NuevaCuenta({ alCrear }: { alCrear: (c: CuentaImportar) => void }) {
  const [nombre, setNombre] = useState("");
  const [clase, setClase] = useState("tarjeta");
  const [estado, setEstado] = useState<{ error?: string; guardando?: boolean }>({});
  async function crear() {
    setEstado({ guardando: true });
    const r = await crearCuentaConciliacion(nombre, clase).catch(() => ({ error: "Se cortó la conexión." }));
    if ("error" in r) return setEstado({ error: r.error });
    alCrear(r);
    setNombre("");
    setEstado({});
  }
  return (
    <details className="rounded-xl border border-border bg-card px-4 py-3 text-sm">
      <summary className={`cursor-pointer rounded font-medium ${anilloFoco}`}>¿No está la cuenta o la tarjeta? Agrégala</summary>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1">
          <span className={labelClass}>Nombre</span>
          <input className={`${fieldClassSm} w-64`} value={nombre} maxLength={80} placeholder="Ej: TDC Banco General 0000" onChange={(e) => setNombre(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1">
          <span className={labelClass}>Qué es</span>
          <select className={fieldClassSm} value={clase} onChange={(e) => setClase(e.target.value)}>
            <option value="tarjeta">Tarjeta de crédito</option>
            <option value="banco">Cuenta de banco</option>
          </select>
        </label>
        <Button type="button" disabled={estado.guardando || nombre.trim().length < 3} onClick={crear}>
          {estado.guardando ? "Agregando…" : "Agregar"}
        </Button>
      </div>
      {estado.error && <p role="alert" className="mt-2 text-destructive">{estado.error}</p>}
    </details>
  );
}

export function ImportarConciliacion({ cuentas: iniciales, puedeCrearCuenta = false }: { cuentas: CuentaImportar[]; puedeCrearCuenta?: boolean }) {
  const [cuentas, setCuentas] = useState<CuentaImportar[]>(iniciales);
  const [paso, setPaso] = useState<Paso>({ tipo: "elegir" });
  const [archivo, setArchivo] = useState("");
  const [leidas, setHojas] = useState<HojaLeida[]>([]);
  // «Cargar desde»: recorta lo anterior (un PDF de movimientos recientes trae también el mes ya cargado).
  const [desde, setDesde] = useState("");
  const hojas = hojasDesde(leidas, desde);
  // La cuenta de cada hoja de extracto ("" = no importar esa hoja).
  const [cuentaDe, setCuentaDe] = useState<Record<string, string>>({});
  // Lo que dijo un extracto en PDF: banco, cuenta y si cuadra con sus saldos.
  const [pdf, setPdf] = useState<{ banco: string | null; cuenta: string | null; diferencia: number | null } | null>(null);

  async function leerPdf(f: File) {
    const permiso = await prepararSubidaExtractoPdf().catch(() => ({ error: "Se cortó la conexión." }));
    if ("error" in permiso) return setPaso({ tipo: "error", mensaje: permiso.error });
    const { error: e } = await supabase.storage.from("fin-comprobantes").uploadToSignedUrl(permiso.ruta, permiso.token, f, { contentType: "application/pdf" });
    if (e) return setPaso({ tipo: "error", mensaje: "No se pudo subir el PDF." });
    const r = await leerExtractoPdf(permiso.ruta, f.name).catch(() => ({ error: "Se cortó la conexión mientras se leía el PDF." }));
    if ("error" in r) return setPaso({ tipo: "error", mensaje: r.error });
    setArchivo(f.name);
    setHojas([r.hoja]);
    setPdf({ banco: r.banco, cuenta: r.cuenta, diferencia: r.diferencia });
    setCuentaDe({ [r.hoja.hoja]: cuentaSugerida(`${r.banco ?? ""} ${r.cuenta ?? ""} ${r.hoja.hoja}`, cuentas) ?? "" });
    setPaso({ tipo: "revisar" });
  }

  async function alElegir(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    if (f.size > MAX_BYTES) {
      setPaso({ tipo: "error", mensaje: "El archivo pasa de 30 MB." });
      return;
    }
    setPaso({ tipo: "leyendo" });
    setPdf(null);
    setDesde("");
    if (f.type === "application/pdf" || /\.pdf$/i.test(f.name)) return leerPdf(f);
    try {
      const leidas = leerConciliacion(await f.arrayBuffer(), f.name);
      if (!leidas.length) {
        setPaso({ tipo: "error", mensaje: "No encontré un extracto (Fecha, Descripción, Débito/Crédito o Monto) ni hojas de Yappy, MiPOS o Servientrega." });
        return;
      }
      setArchivo(f.name);
      setHojas(leidas);
      setCuentaDe(Object.fromEntries(leidas.filter(esExtracto).map((h) => [h.hoja, cuentaSugerida(h.hoja, cuentas) ?? ""])));
      setPaso({ tipo: "revisar" });
    } catch {
      setPaso({ tipo: "error", mensaje: "No pude leer el archivo. ¿Es un Excel (.xlsx) o un CSV?" });
    }
  }

  async function cargar() {
    const r = await cargarConciliacion(archivo, hojas, cuentaDe, (hechos, total, mensaje) =>
      setPaso({ tipo: "cargando", hechos, total, mensaje: mensaje ?? "Cargando…" }),
    );
    if ("error" in r) return setPaso({ tipo: "error", mensaje: r.error });
    setPaso({ tipo: "listo", ...r });
  }

  const extractosSinCuenta = hojas.filter((h) => esExtracto(h) && !cuentaDe[h.hoja]).length;
  const algoParaCargar = hojas.some((h) => h.cobros.length > 0) || hojas.some((h) => esExtracto(h) && cuentaDe[h.hoja]);

  return (
    <div className="flex max-w-5xl flex-col gap-5">
      <label className="flex flex-col gap-1">
        <span className={labelClass}>Libro de conciliación o extracto del banco (.xlsx, .csv o PDF)</span>
        <input
          type="file"
          accept=".xlsx,.xlsm,.xls,.csv,.pdf,text/csv,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={alElegir}
          disabled={paso.tipo === "leyendo" || paso.tipo === "cargando"}
          className={fieldClass}
        />
      </label>

      {paso.tipo === "leyendo" && <ProgresoCarga mensaje="Leyendo el archivo… (un PDF puede tardar hasta un minuto)" />}

      {paso.tipo === "error" && (
        <p role="alert" className="flex items-start gap-2 rounded-md border border-border bg-card px-3 py-2 text-sm">
          <span aria-hidden="true" className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-destructive" />
          {paso.mensaje}
        </p>
      )}

      {leidas.length > 0 && (paso.tipo === "revisar" || paso.tipo === "cargando") && (
        <>
          {pdf && (
            <p className="flex items-start gap-2 rounded-md border border-border bg-card px-3 py-2 text-sm">
              <span aria-hidden="true" className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${pdf.diferencia === null ? "bg-muted-foreground" : Math.abs(pdf.diferencia) < 0.01 ? "bg-success" : "bg-warning"}`} />
              <span>
                Leído del PDF{pdf.banco ? ` · ${pdf.banco}` : ""}{pdf.cuenta ? ` · cuenta …${pdf.cuenta}` : ""}.{" "}
                {pdf.diferencia === null
                  ? "El extracto no trae saldo inicial y final: revisa las líneas antes de cargar."
                  : Math.abs(pdf.diferencia) < 0.01
                    ? "Cuadra con el saldo inicial y final del extracto."
                    : `No cuadra con los saldos del extracto por ${dinero(Math.abs(pdf.diferencia), "USD", { decimales: 2 })}: puede faltar o sobrar una línea. Revisa antes de cargar.`}
              </span>
            </p>
          )}
          <label className="flex w-fit flex-col gap-1">
            <span className={labelClass}>Cargar desde</span>
            <span className="flex items-center gap-2">
              <input
                type="date"
                value={desde}
                onChange={(e) => setDesde(e.target.value)}
                disabled={paso.tipo === "cargando"}
                className={`${fieldClassSm} w-44`}
              />
              {desde && (
                <button type="button" onClick={() => setDesde("")} className={`rounded text-sm text-muted-foreground underline ${anilloFoco}`}>
                  Cargar todo
                </button>
              )}
            </span>
          </label>
          <section aria-labelledby="titulo-hojas" className="rounded-xl border border-border bg-card">
            <h2 id="titulo-hojas" className="border-b border-border bg-muted px-4 py-1.5 text-xs font-medium text-muted-foreground">
              {archivo}
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">Hojas que se van a cargar</caption>
                <thead>
                  <tr className="text-left text-xs text-muted-foreground">
                    <th scope="col" className="px-4 py-2 font-medium">Hoja</th>
                    <th scope="col" className="px-4 py-2 font-medium">Qué es</th>
                    <th scope="col" className="px-4 py-2 text-right font-medium">Filas</th>
                    <th scope="col" className="px-4 py-2 font-medium">Fechas</th>
                    <th scope="col" className="px-4 py-2 text-right font-medium">Descartadas</th>
                    <th scope="col" className="px-4 py-2 font-medium">Cuenta</th>
                  </tr>
                </thead>
                <tbody>
                  {hojas.map((h) => {
                    const filas = esExtracto(h) ? h.lineas.length : h.cobros.length;
                    const fechas = esExtracto(h) ? h.lineas.map((l) => l.fecha) : h.cobros.map((c) => c.fecha);
                    return (
                      <tr key={h.hoja} className="border-t border-border/60">
                        <th scope="row" className="px-4 py-1.5 text-left font-normal">{h.hoja}</th>
                        <td className="px-4 py-1.5">{ETIQUETA_FORMATO[h.formato]}</td>
                        <td className="px-4 py-1.5 text-right tabular-nums">{entero(filas)}</td>
                        <td className="px-4 py-1.5 whitespace-nowrap text-muted-foreground">{rango(fechas)}</td>
                        <td className="px-4 py-1.5 text-right tabular-nums text-muted-foreground">{h.descartadas.length || "—"}</td>
                        <td className="px-4 py-1.5">
                          {esExtracto(h) ? (
                            <span className="flex items-center gap-1.5">
                              {!cuentaDe[h.hoja] && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-warning" />}
                              <select
                                aria-label={`Cuenta de la hoja ${h.hoja}`}
                                className={`${fieldClassSm} max-w-56`}
                                value={cuentaDe[h.hoja] ?? ""}
                                disabled={paso.tipo === "cargando"}
                                onChange={(e) => setCuentaDe((c) => ({ ...c, [h.hoja]: e.target.value }))}
                              >
                                <option value="">No importar</option>
                                {cuentas.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {nombreCuenta(c)}
                                  </option>
                                ))}
                              </select>
                            </span>
                          ) : (
                            <span>{REPORTE_DE[h.formato] ?? "—"}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
          {puedeCrearCuenta && <NuevaCuenta alCrear={(c) => setCuentas((l) => [...l, c].sort((a, b) => a.nombre.localeCompare(b.nombre)))} />}

          {paso.tipo === "cargando" ? (
            <div className="flex flex-col gap-2" aria-live="polite">
              <ProgresoCarga mensaje={`${paso.mensaje} ${entero(paso.hechos)} de ${entero(paso.total)}`} />
              <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                <div className="h-full bg-foreground transition-[width] motion-reduce:transition-none" style={{ width: `${(100 * paso.hechos) / Math.max(paso.total, 1)}%` }} />
              </div>
            </div>
          ) : (
            <>
            {hojas.length > 0 && <ComparacionImportacion key={`${archivo}|${desde}`} comparar={() => compararConciliacion(archivo, hojas)} />}
            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" onClick={cargar} disabled={!algoParaCargar}>
                Cargar al portal
              </Button>
              <Button type="button" variant="secondary" onClick={() => { setHojas([]); setPaso({ tipo: "elegir" }); }}>
                Cancelar
              </Button>
              {extractosSinCuenta > 0 && (
                <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                  <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-warning" />
                  {extractosSinCuenta === 1 ? "Una hoja de extracto no se importa" : `${extractosSinCuenta} hojas de extracto no se importan`}: falta elegir su cuenta.
                </span>
              )}
            </div>
            </>
          )}
        </>
      )}

      {paso.tipo === "listo" && (
        <section aria-live="polite" className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 text-sm">
          <p className="flex items-center gap-2 font-medium">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-success" />
            Cargado: {entero(paso.nuevas)} líneas nuevas · {entero(paso.auto)} conciliadas solas · {entero(paso.sugeridas)} sugeridas ·{" "}
            {entero(paso.pendientes)} sin coincidencia.
          </p>
          {paso.rechazados > 0 && <p className="text-muted-foreground">{entero(paso.rechazados)} filas rechazadas por datos inválidos.</p>}
          <div className="flex flex-wrap gap-3">
            <Link href="/conciliacion-bancaria" className={`rounded-md bg-foreground px-3 py-1.5 font-medium text-background ${anilloFoco}`}>
              Ver la conciliación
            </Link>
            <Link href="/conciliacion-bancaria/cobros-tiendas" className={`rounded-md border border-border px-3 py-1.5 ${anilloFoco}`}>
              Cobros de tiendas
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}
