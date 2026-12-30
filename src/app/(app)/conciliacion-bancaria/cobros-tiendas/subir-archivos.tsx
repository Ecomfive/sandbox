"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { BarraAvance } from "@/components/ui/barra-avance";
import { EstadoVacio } from "@/components/ui/estado-vacio";
import { fieldClassSm } from "@/components/ui/field";
import { Ventana } from "@/components/ui/ventana";
import { COBROS_DESDE, plata, type CuentaCobros } from "@/lib/conciliacion/cobros-tiendas";
import type { HojaLeida } from "@/lib/conciliacion/leer-excel";
import { subirLineasCobros, subirReporteCobros } from "./actions";
import { abrirArchivoDelCorreo, archivosDelCorreo, resolverArchivosDelCorreo, type ArchivoDelCorreo } from "./correo-actions";
import { claseBoton } from "./piezas";

const LOTE = 400;
const NOMBRE_FUENTE = { yappy: "Yappy", mipos: "MiPOS", servientrega: "Servientrega" } as const;

interface Hoja {
  id: string;
  archivo: string;
  hoja: HojaLeida;
  que: string;
  filas: number;
  monto: number;
  /** Por qué no se carga: se muestra, pero no se puede elegir. */
  fuera: string | null;
  cuentaId: string | null;
  elegida: boolean;
}

/** De qué cuenta es un extracto: por el formato y, entre las dos de BAC, porque la de MiPOS recibe las liquidaciones «AFI LIQ». */
function cuentaDe(h: HojaLeida, archivo: string, cuentas: readonly CuentaCobros[]): string | null {
  const de = (clave: CuentaCobros["clave"]) => cuentas.find((c) => c.clave === clave)?.id ?? null;
  if (h.formato === "banco_general") return de("general");
  const entradas = h.lineas.filter((l) => l.monto > 0);
  const liquidaciones = entradas.filter((l) => /AFI ?LIQ|MPH/i.test(l.descripcion)).length;
  if (liquidaciones * 2 > entradas.length || /MIPOS/i.test(`${archivo} ${h.hoja}`)) return de("mipos");
  return h.formato === "bac" ? de("bac") : null;
}

function describir(h: HojaLeida, archivo: string, i: number, cuentas: readonly CuentaCobros[], tiendas: readonly string[]): Hoja {
  const base = { id: `${archivo}|${i}`, archivo, hoja: h, cuentaId: null, fuera: null, elegida: true };
  if (h.lineas.length) {
    const entradas = h.lineas.filter((l) => l.monto > 0);
    const cuentaId = cuentaDe(h, archivo, cuentas);
    return { ...base, que: "Banco", filas: h.lineas.length, monto: entradas.reduce((t, l) => t + l.monto, 0), cuentaId };
  }
  const buenos = h.cobros.filter((c) => !c.anulada);
  const monto = buenos.reduce((t, c) => t + c.monto_bruto, 0);
  const fuente = h.cobros[0]?.fuente ?? "yappy";
  if (fuente !== "servientrega") return { ...base, que: NOMBRE_FUENTE[fuente], filas: h.cobros.length, monto };
  const inf = h.informe;
  const tienda = tiendas.find((t) => inf?.cliente?.toLowerCase().includes(t.toLowerCase()));
  const fuera = inf?.general ? "Es la hoja con todas las tiendas juntas" : !tienda ? `Es de ${inf?.cliente ?? "otra empresa"}` : !inf?.fecha ? "No trae la fecha del informe" : inf.fecha < COBROS_DESDE ? "Es de antes de diciembre" : null;
  return { ...base, que: `Servientrega ${tienda ?? inf?.cliente ?? ""}${inf?.fecha ? `, informe del ${inf.fecha.slice(8, 10)}/${inf.fecha.slice(5, 7)}` : ""}`, filas: h.cobros.length, monto, fuera, elegida: false };
}

/** Sube los archivos del banco, de Yappy, de MiPOS y de Servientrega: el sistema reconoce qué es cada hoja. */
export function SubirArchivos({ cuentas, tiendas, abierto, alCerrar, alTerminar }: { cuentas: CuentaCobros[]; tiendas: string[]; abierto: boolean; alCerrar: () => void; alTerminar: () => void }) {
  const [hojas, setHojas] = useState<Hoja[]>([]);
  const [problemas, setProblemas] = useState<string[]>([]);
  const [leyendo, setLeyendo] = useState(false);
  const [avance, setAvance] = useState<{ hecho: number; total: number } | null>(null);
  const [resultado, setResultado] = useState<string[] | null>(null);
  const [correo, setCorreo] = useState<ArchivoDelCorreo[]>([]);
  /** El nombre con que se leyó cada archivo del correo → su id, para sacarlo de la lista al cargarlo. */
  const [traidos, setTraidos] = useState<ReadonlyMap<string, string>>(new Map());

  useEffect(() => {
    let vivo = true;
    archivosDelCorreo().then((l) => vivo && setCorreo(l), () => {});
    return () => {
      vivo = false;
    };
  }, []);

  async function traer(lista: readonly ArchivoDelCorreo[]) {
    setLeyendo(true);
    const archivos: File[] = [];
    const nombres = new Map(traidos);
    const malos: string[] = [];
    for (const a of lista) {
      try {
        const r = await abrirArchivoDelCorreo(a.id);
        if ("error" in r) throw new Error(r.error);
        const f = await fetch(r.url);
        if (!f.ok) throw new Error();
        // El banco repite el nombre cada día: la fecha en que llegó los distingue.
        const base = `${a.recibidoEn ? `${a.recibidoEn.slice(8, 10)}-${a.recibidoEn.slice(5, 7)} ` : ""}${a.nombre}`;
        let nombre = base;
        for (let i = 2; nombres.has(nombre); i++) nombre = `(${i}) ${base}`;
        nombres.set(nombre, a.id);
        archivos.push(new File([await f.blob()], nombre));
      } catch (e) {
        malos.push(`${a.nombre}: ${e instanceof Error && e.message ? e.message : "no se pudo traer."}`);
      }
    }
    setTraidos(nombres);
    await leer(archivos);
    if (malos.length) setProblemas((p) => [...p, ...malos]);
    setLeyendo(false);
  }

  async function descartar(a: ArchivoDelCorreo) {
    const r = await resolverArchivosDelCorreo([a.id], "descartado").catch(() => ({ error: "No se pudo quitar." }));
    if (r.error) setProblemas([`${a.nombre}: ${r.error}`]);
    else setCorreo((l) => l.filter((x) => x.id !== a.id));
  }

  async function leer(archivos: readonly File[]) {
    if (!archivos.length) return;
    setLeyendo(true);
    setResultado(null);
    const malos: string[] = [];
    const nuevas: Hoja[] = [];
    const { leerConciliacion } = await import("@/lib/importar/cargas/conciliacion");
    for (const a of archivos) {
      try {
        const leidas = leerConciliacion(await a.arrayBuffer(), a.name);
        if (!leidas.length) malos.push(`${a.name}: no se reconoció como un archivo del banco, de Yappy, de MiPOS ni de Servientrega.`);
        nuevas.push(...leidas.map((h, i) => describir(h, a.name, i, cuentas, tiendas)));
      } catch {
        malos.push(`${a.name}: no se pudo abrir.`);
      }
    }
    // De Servientrega se propone solo el informe más nuevo: los anteriores ya se cargaron.
    const ultima = nuevas.filter((h) => !h.fuera && h.hoja.informe?.fecha).map((h) => h.hoja.informe!.fecha!).sort().at(-1);
    for (const h of nuevas) if (!h.fuera && h.hoja.informe) h.elegida = h.hoja.informe.fecha === ultima;
    setHojas((antes) => [...antes.filter((h) => !nuevas.some((n) => n.archivo === h.archivo)), ...nuevas]);
    setProblemas(malos);
    setLeyendo(false);
  }

  const elegidas = hojas.filter((h) => h.elegida && !h.fuera);
  const sinCuenta = elegidas.some((h) => h.hoja.lineas.length > 0 && !h.cuentaId);
  const cambiar = (id: string, cambio: Partial<Hoja>) => setHojas((hs) => hs.map((h) => (h.id === id ? { ...h, ...cambio } : h)));

  async function subir() {
    const total = elegidas.reduce((t, h) => t + h.filas, 0);
    let hecho = 0;
    const lineas: string[] = [];
    setAvance({ hecho, total });
    try {
      for (const h of elegidas) {
        const deBanco = h.hoja.lineas.length > 0;
        const filas: unknown[] = deBanco ? h.hoja.lineas : h.hoja.cobros;
        let nuevas = 0;
        let repetidas = 0;
        let rechazadas = 0;
        for (let i = 0; i < filas.length; i += LOTE) {
          const lote = filas.slice(i, i + LOTE);
          const r = deBanco
            ? await subirLineasCobros(h.cuentaId!, h.archivo, h.hoja.hoja, h.hoja.formato, lote)
            : await subirReporteCobros(lote, h.hoja.informe?.fecha ? { numero: h.hoja.informe.numero, fecha: h.hoja.informe.fecha } : null);
          if ("error" in r) throw new Error(`${h.que}: ${r.error}`);
          rechazadas += r.rechazados;
          if ("nuevas" in r) nuevas += r.nuevas;
          else repetidas += r.repetidas;
          hecho += lote.length;
          setAvance({ hecho, total });
        }
        lineas.push([`${h.que}: ${h.filas} ${h.filas === 1 ? "fila" : "filas"}`, deBanco ? `${nuevas} nuevas` : "", repetidas ? `${repetidas} ya venían en otro informe` : "", rechazadas ? `${rechazadas} no se pudieron leer` : ""].filter(Boolean).join(", "));
      }
      const usados = [...new Set(elegidas.map((h) => traidos.get(h.archivo)).filter((x): x is string => !!x))];
      // Lo cargado ya entró: si esto falla, el archivo sigue en la lista y volver a cargarlo no repite nada.
      if (usados.length) await resolverArchivosDelCorreo(usados, "cargado").catch(() => null);
      setHojas([]);
      setResultado(null);
      alTerminar();
      alCerrar();
    } catch (e) {
      setResultado([...lineas, e instanceof Error && e.message ? e.message : "Se cortó la conexión. Vuelve a subirlos: lo que ya entró no se repite."]);
    } finally {
      setAvance(null);
    }
  }

  return (
    <Ventana abierto={abierto} alCerrar={() => !avance && alCerrar()} titulo="Subir archivos" ancho="lg">
      <div className="flex flex-col gap-4 p-4">
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">Banco, Yappy, MiPOS y Servientrega</span>
          <input
            type="file"
            multiple
            accept=".xlsx,.xls,.csv,.txt"
            disabled={leyendo || !!avance}
            onChange={(e) => {
              // La lista del campo se vacía al limpiarlo: se copia antes.
              void leer([...(e.target.files ?? [])]);
              e.target.value = "";
            }}
            className="text-sm file:mr-3 file:min-h-10 file:rounded-md file:border file:border-solid file:border-border-control file:bg-card file:px-3 file:text-sm file:font-medium"
          />
        </label>
        {correo.some((a) => ![...traidos.values()].includes(a.id)) && (
          <section aria-label="Llegaron por correo" className="flex flex-col gap-2 rounded-lg border border-border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="m-0 text-sm font-medium">Llegaron por correo</h3>
              <button type="button" disabled={leyendo || !!avance} onClick={() => traer(correo.filter((a) => ![...traidos.values()].includes(a.id)))} className={claseBoton}>
                Traer todos
              </button>
            </div>
            <ul className="m-0 flex max-h-48 list-none flex-col overflow-y-auto p-0">
              {correo
                .filter((a) => ![...traidos.values()].includes(a.id))
                .map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-border py-2 first:border-0">
                    <span className="flex min-w-0 flex-1 basis-48 flex-col">
                      <span className="truncate text-sm">{a.nombre}</span>
                      <span className="truncate text-xs text-muted-foreground">{[a.recibidoEn && `${a.recibidoEn.slice(8, 10)}/${a.recibidoEn.slice(5, 7)}`, a.de].filter(Boolean).join(", ")}</span>
                    </span>
                    <span className="flex gap-2">
                      <button type="button" disabled={leyendo || !!avance} onClick={() => traer([a])} aria-label={`Traer ${a.nombre}`} className={claseBoton}>
                        Traer
                      </button>
                      <button type="button" disabled={leyendo || !!avance} onClick={() => descartar(a)} aria-label={`Descartar ${a.nombre}`} className={claseBoton}>
                        Descartar
                      </button>
                    </span>
                  </li>
                ))}
            </ul>
          </section>
        )}
        {leyendo && <p role="status" className="m-0 text-sm text-muted-foreground">Leyendo los archivos…</p>}
        {problemas.length > 0 && (
          <ul role="alert" className="m-0 flex list-none flex-col gap-1 p-0 text-sm text-destructive">
            {problemas.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
        {hojas.length ? (
          <ul className="m-0 flex max-h-[50vh] list-none flex-col overflow-y-auto rounded-lg border border-border p-0">
            {hojas.map((h) => (
              <li key={h.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border px-3 py-2 last:border-0">
                <label className={`flex min-w-0 flex-1 basis-60 items-start gap-3 ${h.fuera ? "text-muted-foreground" : ""}`}>
                  <input type="checkbox" checked={h.elegida && !h.fuera} disabled={!!h.fuera || !!avance} onChange={(e) => cambiar(h.id, { elegida: e.target.checked })} className="mt-1 h-4 w-4" />
                  <span className="flex min-w-0 flex-col">
                    <span className="text-sm font-medium">{h.que}</span>
                    <span className="truncate text-xs text-muted-foreground">{h.fuera ?? `${h.archivo}${h.hoja.hoja && !h.archivo.startsWith(h.hoja.hoja) ? `, hoja ${h.hoja.hoja}` : ""}`}</span>
                  </span>
                </label>
                {h.hoja.lineas.length > 0 && (
                  <select aria-label={`Cuenta de ${h.archivo}`} value={h.cuentaId ?? ""} disabled={!!avance} onChange={(e) => cambiar(h.id, { cuentaId: e.target.value || null })} className={`min-h-9 ${fieldClassSm}`}>
                    <option value="">Elige la cuenta</option>
                    {cuentas.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nombre}
                      </option>
                    ))}
                  </select>
                )}
                <span className="text-right text-sm tabular-nums">
                  {plata(h.monto)}
                  <span className="block text-xs text-muted-foreground">
                    {h.filas} {h.filas === 1 ? "fila" : "filas"}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          !leyendo && <EstadoVacio mensaje="Elige uno o varios archivos." />
        )}
        {resultado && (
          <ul role="alert" className="m-0 flex list-none flex-col gap-1 p-0 text-sm">
            {resultado.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        )}
        {avance && <BarraAvance hecho={avance.hecho} total={avance.total} texto="Guardando los archivos" etiqueta="Avance de la carga" unidad="filas" />}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={alCerrar} disabled={!!avance}>
            Cancelar
          </Button>
          <Button type="button" onClick={subir} disabled={!elegidas.length || sinCuenta || leyendo || !!avance}>
            {avance ? "Subiendo…" : "Subir y cruzar"}
          </Button>
        </div>
      </div>
    </Ventana>
  );
}
