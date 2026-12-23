"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { claseCifra } from "@/components/af4/estilos-af4";
import { anilloFoco, fieldClass, labelClass } from "@/components/ui/field";
import { Ventana } from "@/components/ui/ventana";
import { useToast } from "@/components/ui/toast";
import { dinero2, entero } from "@/lib/af4/formato";
import { fechaCorta } from "@/lib/af4/fecha";
import type { PlanPartida, ResumenClickup, ResumenEstado } from "@/lib/finanzas/financiamientos-servidor";
import { aplicarClickup, aplicarEstadoCuenta, previsualizarClickup, previsualizarEstadoCuenta } from "./actions";

type Hoja = { nombre: string; filas: (string | number | null)[][] };
const MAX_BYTES = 10 * 1024 * 1024;

/** Lee el Excel en el navegador: las celdas como números (las fechas, como número de serie) o texto. */
async function leerLibro(archivo: File): Promise<Hoja[]> {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(await archivo.arrayBuffer());
  return wb.SheetNames.map((nombre) => ({
    nombre,
    filas: XLSX.utils
      .sheet_to_json<unknown[]>(wb.Sheets[nombre], { header: 1, raw: true, defval: null })
      .slice(0, 5000)
      .map((f) => f.slice(0, 60).map((c) => (typeof c === "number" || typeof c === "string" ? c : c === null || c === undefined ? null : String(c)))),
  }));
}

const botonSecundario = `inline-flex items-center gap-1.5 rounded-md border border-border-control bg-card px-3 py-2 text-sm font-medium hover:bg-accent ${anilloFoco}`;
const botonPrincipal = `rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background disabled:opacity-50 ${anilloFoco}`;

function Archivo({ id, alElegir, ocupado }: { id: string; alElegir: (f: File) => void; ocupado: boolean }) {
  return (
    <label htmlFor={id} className="flex flex-col gap-1">
      <span className={labelClass}>Archivo de Excel (.xlsx)</span>
      <input
        id={id}
        type="file"
        accept=".xlsx,.xls"
        disabled={ocupado}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) alElegir(f);
        }}
        className={fieldClass}
      />
    </label>
  );
}

export function ImportarClickup({ financistas }: { financistas: { id: string; nombre: string }[] }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [abierto, setAbierto] = useState(false);
  const [financista, setFinancista] = useState(financistas.find((f) => /ortoped/i.test(f.nombre))?.id ?? financistas[0]?.id ?? "");
  const [filas, setFilas] = useState<Hoja["filas"] | null>(null);
  const [resumen, setResumen] = useState<ResumenClickup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, start] = useTransition();

  const cerrar = () => {
    setAbierto(false);
    setFilas(null);
    setResumen(null);
    setError(null);
  };
  const leer = (f: File) =>
    start(async () => {
      setError(null);
      setResumen(null);
      if (f.size > MAX_BYTES) return setError("El archivo pasa de 10 MB.");
      try {
        const hojas = await leerLibro(f);
        const hoja = hojas.find((h) => h.filas.some((r) => r.includes("Task ID"))) ?? hojas[0];
        if (!hoja) return setError("El archivo no tiene hojas.");
        setFilas(hoja.filas);
        const r = await previsualizarClickup(hoja.filas, financista);
        if ("error" in r) return setError(r.error);
        setResumen(r);
      } catch {
        setError("No se pudo leer el archivo. ¿Es el Excel que exporta ClickUp?");
      }
    });

  return (
    <>
      <button type="button" onClick={() => setAbierto(true)} className={botonSecundario} aria-haspopup="dialog">
        Importar de ClickUp
      </button>
      {abierto && (
        <Ventana abierto alCerrar={cerrar} lado="derecha" ancho="xl" titulo={<span className="text-lg font-semibold">Importar financiamientos de ClickUp</span>}>
          <div className="flex flex-col gap-4 p-5 text-sm">
            <p className="text-muted-foreground">
              El export de la lista de financiamientos (Task ID, inversión, porcentaje, retorno, fechas). Se puede volver a importar: lo que ya está se actualiza y no se repite; los países que se hayan elegido aquí se respetan.
            </p>
            <label className="flex flex-col gap-1">
              <span className={labelClass}>Financista</span>
              <select value={financista} onChange={(e) => setFinancista(e.target.value)} className={fieldClass}>
                {financistas.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.nombre}
                  </option>
                ))}
              </select>
            </label>
            <Archivo id="clickup-archivo" alElegir={leer} ocupado={pendiente} />
            {pendiente && !resumen && <p aria-live="polite">Leyendo…</p>}
            {error && (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            )}
            {resumen && <ResumenDeClickup r={resumen} />}
            {resumen && filas && (
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={pendiente}
                  onClick={() =>
                    start(async () => {
                      const r = await aplicarClickup(filas, financista);
                      if ("error" in r) return setError(r.error);
                      mostrarToast(`${r.leidos} financiamientos importados`, "success");
                      router.refresh();
                      cerrar();
                    })
                  }
                  className={botonPrincipal}
                >
                  {pendiente ? "Importando…" : `Importar ${entero(resumen.leidos)} financiamientos`}
                </button>
              </div>
            )}
          </div>
        </Ventana>
      )}
    </>
  );
}

function ResumenDeClickup({ r }: { r: ResumenClickup }) {
  return (
    <div className="flex flex-col gap-4">
      <p>
        {entero(r.leidos)} financiamientos: {entero(r.nuevos)} nuevos y {entero(r.actualizados)} que ya estaban (se actualizan). {entero(r.pagos)} ya devueltos con quién pagó.
      </p>
      <div className="overflow-x-auto rounded-md border border-border">
        <table className="w-full text-sm">
          <caption className="sr-only">Por país del financiamiento</caption>
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th className="px-3 py-2 font-medium">País</th>
              <th className="px-3 py-2 text-right font-medium">Cantidad</th>
              <th className="px-3 py-2 text-right font-medium">Inversión</th>
              <th className="px-3 py-2 text-right font-medium">Retorno</th>
              <th className="px-3 py-2 text-right font-medium">Pagó Panamá</th>
              <th className="px-3 py-2 text-right font-medium">Por confirmar</th>
              <th className="px-3 py-2 text-right font-medium">En tránsito</th>
            </tr>
          </thead>
          <tbody>
            {r.porPais.map((p) => (
              <tr key={p.pais} className="border-t border-border">
                <td className="px-3 py-1.5">{p.nombre}</td>
                <td className={`px-3 py-1.5 text-right ${claseCifra}`}>{entero(p.financiamientos)}</td>
                <td className={`px-3 py-1.5 text-right ${claseCifra}`}>{dinero2(p.inversion)}</td>
                <td className={`px-3 py-1.5 text-right ${claseCifra}`}>{dinero2(p.retorno)}</td>
                <td className={`px-3 py-1.5 text-right ${claseCifra}`}>{entero(p.pagaPanama)}</td>
                <td className={`px-3 py-1.5 text-right ${claseCifra}`}>{entero(p.porConfirmar)}</td>
                <td className={`px-3 py-1.5 text-right ${claseCifra}`}>{entero(p.enTransito)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {r.cruces.length > 0 && (
        <div>
          <h3 className="text-xs font-semibold">Cuentas entre países que se crean</h3>
          <ul className="mt-1 list-disc pl-5">
            {r.cruces.map((c) => (
              <li key={`${c.de}|${c.a}`}>
                {c.a} le debe a {c.de}: <span className={claseCifra}>{dinero2(c.monto)}</span> ({entero(c.cantidad)} financiamientos que pagó {c.de})
              </li>
            ))}
          </ul>
        </div>
      )}
      {r.porConfirmar > 0 && (
        <p className="flex gap-2">
          <span aria-hidden="true" className="mt-1.5 size-2 shrink-0 rounded-full bg-warning" />
          <span>
            {entero(r.porConfirmar)} ya se devolvieron según ClickUp, pero no se sabe qué país pagó: quedan «Por confirmar quién pagó». Se confirman después en la lista (marcarlos y «Registrar el pago de lo pendiente»). Los de México que pagó Panamá los marca el estado de cuenta entre los dos países.
          </span>
        </p>
      )}
      {r.sinPais.length > 0 && (
        <p className="flex gap-2">
          <span aria-hidden="true" className="mt-1.5 size-2 shrink-0 rounded-full bg-warning" />
          <span>Sin país reconocible por su orden (quedan para Panamá; se cambian en su ficha): {r.sinPais.slice(0, 12).join(", ")}{r.sinPais.length > 12 ? "…" : ""}</span>
        </p>
      )}
      {r.otrosDelFinancista.cantidad > 0 && (
        <p className="flex gap-2">
          <span aria-hidden="true" className="mt-1.5 size-2 shrink-0 rounded-full bg-warning" />
          <span>
            El financista ya tiene {entero(r.otrosDelFinancista.cantidad)} movimientos cargados de otra forma ({dinero2(r.otrosDelFinancista.monto)}). Si repiten algo de ClickUp, quítalos en Préstamos del grupo después de importar.
          </span>
        </p>
      )}
      {r.omitidas.length > 0 && (
        <details>
          <summary className={`cursor-pointer ${anilloFoco}`}>{entero(r.omitidas.length)} filas no se importan</summary>
          <ul className="mt-1 list-disc pl-5 text-muted-foreground">
            {r.omitidas.slice(0, 40).map((o) => (
              <li key={`${o.fila}-${o.motivo}`}>
                Fila {o.fila}: {o.motivo}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

const ACCION: Record<PlanPartida["accion"], { texto: string; punto: string }> = {
  pago: { texto: "Pago de financiamiento", punto: "bg-success" },
  movimiento: { texto: "Se importa", punto: "bg-success" },
  ya_esta: { texto: "Ya importado", punto: "bg-muted-foreground" },
  repetido: { texto: "Ya está en el sistema", punto: "bg-muted-foreground" },
  sin_fecha: { texto: "Sin fecha", punto: "bg-warning" },
};
const TIPO: Record<PlanPartida["tipo"], string> = { pago_financiamiento: "Pago de financiamiento", prestamo: "Préstamo", costo: "Costo", abono: "Abono" };

export function ImportarEstadoCuenta() {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [abierto, setAbierto] = useState(false);
  const [hojas, setHojas] = useState<Hoja[] | null>(null);
  const [resumen, setResumen] = useState<ResumenEstado | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, start] = useTransition();
  const cerrar = () => {
    setAbierto(false);
    setHojas(null);
    setResumen(null);
    setError(null);
  };
  const leer = (f: File) =>
    start(async () => {
      setError(null);
      setResumen(null);
      if (f.size > MAX_BYTES) return setError("El archivo pasa de 10 MB.");
      try {
        const h = await leerLibro(f);
        setHojas(h);
        const r = await previsualizarEstadoCuenta(h);
        if ("error" in r) return setError(r.error);
        setResumen(r);
      } catch {
        setError("No se pudo leer el archivo.");
      }
    });
  const nuevas = resumen?.partidas.filter((p) => p.accion === "pago" || p.accion === "movimiento") ?? [];
  return (
    <>
      <button type="button" onClick={() => setAbierto(true)} className={botonSecundario} aria-haspopup="dialog">
        Importar estado de cuenta entre países
      </button>
      {abierto && (
        <Ventana abierto alCerrar={cerrar} lado="derecha" ancho="xl" titulo={<span className="text-lg font-semibold">Importar un estado de cuenta entre países</span>}>
          <div className="flex flex-col gap-4 p-5 text-sm">
            <p className="text-muted-foreground">
              Los Excel de lo que se deben los países («lo que México le debe a Panamá», «lo que Costa Rica le debe a Panamá»). Los pagos de financiamientos se registran en su financiamiento (con el país que pagó) y lo demás queda como préstamo o abono entre los dos países. Lo que ya está en el sistema no se repite.
            </p>
            <Archivo id="estado-archivo" alElegir={leer} ocupado={pendiente} />
            {pendiente && !resumen && <p aria-live="polite">Leyendo…</p>}
            {error && (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            )}
            {resumen && (
              <>
                <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div>
                    <dt className="text-xs text-muted-foreground">Quién debe</dt>
                    <dd className="font-medium">
                      {resumen.deudor} → {resumen.acreedor}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Deuda en el Excel</dt>
                    <dd className={claseCifra}>{dinero2(resumen.totales.deuda)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Abonos</dt>
                    <dd className={claseCifra}>{dinero2(resumen.totales.abonos)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Corte</dt>
                    <dd>{resumen.corte ? fechaCorta(resumen.corte) : "—"}</dd>
                  </div>
                </dl>
                {resumen.informativo.length > 0 && (
                  <ul className="flex flex-col gap-1 rounded-md border border-border p-3">
                    {resumen.informativo.map((x) => (
                      <li key={x.concepto}>
                        <span className="font-medium">{x.concepto}</span>: <span className={claseCifra}>{dinero2(x.monto)}</span>
                        {x.enSistema !== null && (
                          <span className="block text-xs text-muted-foreground">
                            No se importa del Excel: sale de los financiamientos que pagó {resumen.acreedor}. Hoy el sistema cobra por ellos {dinero2(x.enSistema)}.
                          </span>
                        )}
                        {x.enSistema === null && x.nota && <span className="block text-xs text-muted-foreground">{x.nota}</span>}
                      </li>
                    ))}
                  </ul>
                )}
                <div className="overflow-x-auto rounded-md border border-border">
                  <table className="w-full text-sm">
                    <caption className="sr-only">Partidas del estado de cuenta</caption>
                    <thead>
                      <tr className="text-left text-xs text-muted-foreground">
                        <th className="px-3 py-2 font-medium">Fecha</th>
                        <th className="px-3 py-2 font-medium">Tipo</th>
                        <th className="px-3 py-2 font-medium">Concepto</th>
                        <th className="px-3 py-2 text-right font-medium">Monto</th>
                        <th className="px-3 py-2 font-medium">Qué se hace</th>
                      </tr>
                    </thead>
                    <tbody>
                      {resumen.partidas.map((p) => (
                        <tr key={p.clave} className="border-t border-border align-top">
                          <td className="whitespace-nowrap px-3 py-1.5 tabular-nums">{p.fecha ? fechaCorta(p.fecha) : "—"}</td>
                          <td className="whitespace-nowrap px-3 py-1.5">{TIPO[p.tipo]}</td>
                          <td className="px-3 py-1.5">{p.concepto}</td>
                          <td className={`whitespace-nowrap px-3 py-1.5 text-right ${claseCifra}`}>{dinero2(p.monto)}</td>
                          <td className="px-3 py-1.5">
                            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                              <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${ACCION[p.accion].punto}`} />
                              {ACCION[p.accion].texto}
                            </span>
                            <span className="block text-xs text-muted-foreground">{p.detalle}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex items-center justify-end gap-3">
                  {!nuevas.length && <span className="text-muted-foreground">Todo ya está en el sistema.</span>}
                  <button
                    type="button"
                    disabled={pendiente || !nuevas.length || !hojas}
                    onClick={() =>
                      start(async () => {
                        const r = await aplicarEstadoCuenta(hojas);
                        if ("error" in r) return setError(r.error);
                        mostrarToast(`${nuevas.length} partidas importadas`, "success");
                        router.refresh();
                        cerrar();
                      })
                    }
                    className={botonPrincipal}
                  >
                    {pendiente ? "Importando…" : `Importar ${entero(nuevas.length)} partidas`}
                  </button>
                </div>
              </>
            )}
          </div>
        </Ventana>
      )}
    </>
  );
}
