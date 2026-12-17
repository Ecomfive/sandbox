"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { claseCifra } from "@/components/af4/estilos-af4";
import { anilloFoco, fieldClassSm, labelClassSm } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { fechaCorta } from "@/lib/af4/fecha";
import { dinero2, SIN_DATO } from "@/lib/af4/formato";
import { decidirFactura, verificarFactura } from "../actions";
import { ETIQUETA_ESTADO, type FilaFactura } from "../datos";
import { BotonPdf } from "../lector-correos";
import { EncabezadoFecha, ordenarPorFecha, useOrdenFecha } from "../orden-fecha";

interface Opcion {
  id: string;
  nombre: string;
}

interface DefectoSuscripcion {
  id: string;
  unidadId: string | null;
  tipoId: string | null;
  cuentaId: string | null;
  enEerr: boolean;
  enFlujo: boolean;
  registrarSolo: boolean;
  correoCuenta: string;
}

type Filtro = FilaFactura["estado"] | "todas";
const FILTROS: { id: Filtro; etiqueta: string }[] = [
  { id: "por_revisar", etiqueta: "Por revisar" },
  { id: "devuelta", etiqueta: "Devueltas" },
  { id: "en_libro", etiqueta: "En el libro" },
  { id: "descartada", etiqueta: "Descartadas" },
  { id: "todas", etiqueta: "Todas" },
];

const descripcionDe = (f: FilaFactura) => [f.servicio, f.concepto, f.numero ? `Fact. ${f.numero}` : null].filter(Boolean).join(" · ").slice(0, 500) || "Factura";

export function Bandeja({
  facturas,
  suscripciones,
  tiendas,
  tipos,
  cuentas,
  puedeEscribir,
}: {
  facturas: FilaFactura[];
  suscripciones: DefectoSuscripcion[];
  tiendas: Opcion[];
  tipos: Opcion[];
  cuentas: Opcion[];
  puedeEscribir: boolean;
}) {
  const [filtro, setFiltro] = useState<Filtro>("por_revisar");
  const [quien, setQuien] = useState("");
  const orden = useOrdenFecha();
  const lista = useMemo(
    () => ordenarPorFecha(facturas.filter((f) => (filtro === "todas" || f.estado === filtro) && (!quien || f.usuarioNombre === quien)), orden),
    [facturas, filtro, quien, orden],
  );
  const [elegida, setElegida] = useState<string | null>(null);
  const actual = lista.find((f) => f.id === elegida) ?? lista[0] ?? null;
  const personas = [...new Set(facturas.map((f) => f.usuarioNombre).filter(Boolean))].sort();
  const cuenta = (e: Filtro) => facturas.filter((f) => e === "todas" || f.estado === e).length;
  const porRevisar = facturas.filter((f) => f.estado === "por_revisar");
  const totalPorRevisar = porRevisar.filter((f) => f.moneda === "USD").reduce((a, f) => a + (f.total ?? 0), 0);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {FILTROS.map((x) => (
          <button
            key={x.id}
            type="button"
            onClick={() => {
              setFiltro(x.id);
              setElegida(null);
            }}
            aria-pressed={filtro === x.id}
            className={`rounded-full border px-3 py-1 ${filtro === x.id ? "border-transparent bg-[var(--primario)] text-white" : "border-border bg-card hover:bg-accent"} ${anilloFoco}`}
          >
            {x.etiqueta} <span className={claseCifra}>{cuenta(x.id)}</span>
          </button>
        ))}
        <select value={quien} onChange={(e) => setQuien(e.target.value)} className={`${fieldClassSm} ml-auto w-auto`} aria-label="De quién">
          <option value="">Todo el equipo</option>
          {personas.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <span className="text-muted-foreground">
          Por revisar: <span className={`font-medium text-foreground ${claseCifra}`}>{dinero2(totalPorRevisar)}</span>
        </span>
      </div>

      {lista.length === 0 ? (
        <p className="rounded-md border border-border bg-card px-4 py-6 text-sm text-muted-foreground">{filtro === "por_revisar" ? "No hay facturas por revisar." : "No hay facturas aquí."}</p>
      ) : (
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
          <div className="overflow-hidden rounded-md border border-border bg-card">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-muted text-left text-xs text-muted-foreground">
                  <th className="px-3 py-1 font-medium" aria-sort={orden === "desc" ? "descending" : "ascending"}>
                    <EncabezadoFecha />
                  </th>
                  <th className="px-3 py-2 font-medium">De</th>
                  <th className="px-3 py-2 font-medium">Servicio</th>
                  <th className="px-3 py-2 text-right font-medium">Monto</th>
                  <th className="px-3 py-2 font-medium">Estado</th>
                </tr>
              </thead>
              <tbody>
                {lista.map((f) => (
                  <tr
                    key={f.id}
                    onClick={() => setElegida(f.id)}
                    className={`cursor-pointer border-t border-border/60 ${actual?.id === f.id ? "bg-accent" : "hover:bg-muted"}`}
                  >
                    <td className="whitespace-nowrap px-3 py-1.5">{f.fecha ? fechaCorta(f.fecha) : SIN_DATO}</td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-muted-foreground">{f.usuarioNombre.split(" ")[0]}</td>
                    <td className="px-3 py-1.5">
                      <button type="button" onClick={() => setElegida(f.id)} className={`text-left font-medium ${anilloFoco}`}>
                        {f.servicio ?? f.proveedor ?? SIN_DATO}
                      </button>
                      <span className="block max-w-xs truncate text-xs text-muted-foreground">{f.concepto ?? f.asunto ?? ""}</span>
                    </td>
                    <td className={`whitespace-nowrap px-3 py-1.5 text-right ${claseCifra}`}>{dinero2(f.total, f.moneda)}</td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-xs text-muted-foreground">
                      {ETIQUETA_ESTADO[f.estado]}
                      {f.automatica ? " (sola)" : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {actual && (
            <Ficha
              key={actual.id}
              f={actual}
              sus={suscripciones.find((s) => s.id === actual.suscripcionId) ?? null}
              tiendas={tiendas}
              tipos={tipos}
              cuentas={cuentas}
              puedeEscribir={puedeEscribir}
            />
          )}
        </div>
      )}
    </div>
  );
}

function Ficha({ f, sus, tiendas, tipos, cuentas, puedeEscribir }: { f: FilaFactura; sus: DefectoSuscripcion | null; tiendas: Opcion[]; tipos: Opcion[]; cuentas: Opcion[]; puedeEscribir: boolean }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [ocupado, empezar] = useTransition();
  const [unidadId, setUnidad] = useState(sus?.unidadId ?? "");
  const [tipoId, setTipo] = useState(sus?.tipoId ?? "");
  const [cuentaId, setCuenta] = useState(sus?.cuentaId ?? "");
  const [mes, setMes] = useState((f.fecha ?? "").slice(0, 7));
  const [fechaPago, setFechaPago] = useState(f.fecha ?? "");
  const [monto, setMonto] = useState(f.moneda === "USD" && f.total !== null ? f.total.toFixed(2) : "");
  const [descripcion, setDescripcion] = useState(descripcionDe(f));
  const [enEerr, setEerr] = useState(sus?.enEerr ?? true);
  const [enFlujo, setFlujo] = useState(sus?.enFlujo ?? true);
  const [registrarSolo, setSolo] = useState(sus?.registrarSolo ?? false);
  const [nota, setNota] = useState(f.nota ?? "");
  const abierta = f.estado !== "en_libro";

  const verificar = () =>
    empezar(async () => {
      const r = await verificarFactura({ id: f.id, unidadId, tipoId, cuentaId: cuentaId || null, mes, fechaPago: fechaPago || null, monto: Number(monto.replace(/[$,\s]/g, "")), descripcion, enEerr, enFlujo, registrarSolo });
      if ("error" in r) mostrarToast(r.error, "destructive");
      else {
        mostrarToast(r.aviso ?? "Verificada: ya está en el libro con su PDF.", r.aviso ? "info" : "success");
        router.refresh();
      }
    });
  const decidir = (d: "devolver" | "descartar" | "reabrir") =>
    empezar(async () => {
      const r = await decidirFactura(f.id, d, nota);
      if (r.error) mostrarToast(r.error, "destructive");
      else router.refresh();
    });

  return (
    <aside className="flex flex-col gap-3 rounded-md border border-border bg-card p-4 text-sm">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-semibold">{f.servicio ?? f.proveedor ?? "Factura"}</p>
          <p className="text-xs text-muted-foreground">
            {f.proveedor && f.proveedor !== f.servicio ? `${f.proveedor} · ` : ""}
            {f.numero ? `N.º ${f.numero} · ` : ""}
            {f.tarjeta4 ? `Tarjeta •••• ${f.tarjeta4}` : "Tarjeta no indicada"}
          </p>
        </div>
        {f.tienePdf ? <BotonPdf id={f.id} /> : <span className="text-xs text-muted-foreground">Sin PDF</span>}
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
        <dt className="text-muted-foreground">Llegó a</dt>
        <dd>
          {f.usuarioNombre} · {f.correoCuenta ?? SIN_DATO}
        </dd>
        <dt className="text-muted-foreground">Correo</dt>
        <dd className="truncate" title={f.asunto ?? undefined}>
          {f.asunto ?? SIN_DATO}
        </dd>
        <dt className="text-muted-foreground">Cobrado</dt>
        <dd className={claseCifra}>
          {dinero2(f.total, f.moneda)}
          {f.itbms ? ` (ITBMS ${dinero2(f.itbms, f.moneda)})` : ""} · {f.fecha ? fechaCorta(f.fecha) : SIN_DATO}
        </dd>
        {f.revisadoPor && (
          <>
            <dt className="text-muted-foreground">Revisó</dt>
            <dd>{f.revisadoPor}</dd>
          </>
        )}
      </dl>

      {abierta ? (
        <fieldset disabled={!puedeEscribir || ocupado} className="flex flex-col gap-2">
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-0.5">
              <span className={labelClassSm}>Tienda</span>
              <select value={unidadId} onChange={(e) => setUnidad(e.target.value)} className={fieldClassSm}>
                <option value="">Elegir…</option>
                {tiendas.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.nombre}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-0.5">
              <span className={labelClassSm}>Tipo</span>
              <select value={tipoId} onChange={(e) => setTipo(e.target.value)} className={fieldClassSm}>
                <option value="">Elegir…</option>
                {tipos.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.nombre}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-0.5">
              <span className={labelClassSm}>Mes</span>
              <input type="month" value={mes} onChange={(e) => setMes(e.target.value)} className={fieldClassSm} />
            </label>
            <label className="flex flex-col gap-0.5">
              <span className={labelClassSm}>Fecha de pago</span>
              <input type="date" value={fechaPago} onChange={(e) => setFechaPago(e.target.value)} className={fieldClassSm} />
            </label>
            <label className="flex flex-col gap-0.5">
              <span className={labelClassSm}>Monto en USD{f.moneda !== "USD" ? ` (cobró ${dinero2(f.total, f.moneda)})` : ""}</span>
              <input inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value)} className={`${fieldClassSm} ${claseCifra}`} />
            </label>
            <label className="flex flex-col gap-0.5">
              <span className={labelClassSm}>Forma de pago</span>
              <select value={cuentaId} onChange={(e) => setCuenta(e.target.value)} className={fieldClassSm}>
                <option value="">Sin indicar</option>
                {cuentas.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="flex flex-col gap-0.5">
            <span className={labelClassSm}>Descripción en el libro</span>
            <input value={descripcion} onChange={(e) => setDescripcion(e.target.value)} className={fieldClassSm} />
          </label>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={enEerr} onChange={(e) => setEerr(e.target.checked)} /> En el estado de resultados
            </label>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={enFlujo} onChange={(e) => setFlujo(e.target.checked)} /> En el flujo de caja
            </label>
            {f.suscripcionId && (
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={registrarSolo} onChange={(e) => setSolo(e.target.checked)} /> Las próximas de este servicio entran solas al libro
              </label>
            )}
          </div>
          <button type="button" onClick={verificar} className={`boton-neon rounded-md px-3 py-1.5 font-medium text-white disabled:opacity-50 ${anilloFoco}`}>
            {ocupado ? "Guardando…" : "Verificar y pasar al libro"}
          </button>
          <div className="flex flex-col gap-1 border-t border-border pt-2">
            <label className="flex flex-col gap-0.5">
              <span className={labelClassSm}>Nota para {f.usuarioNombre.split(" ")[0] || "quien la recibió"} (al devolver o descartar)</span>
              <input value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Ej.: falta la factura con RUC" className={fieldClassSm} />
            </label>
            <div className="flex gap-2">
              {f.estado === "por_revisar" ? (
                <>
                  <button type="button" onClick={() => decidir("devolver")} className={`rounded-md border border-border-control px-2.5 py-1 text-xs ${anilloFoco}`}>
                    Devolver
                  </button>
                  <button type="button" onClick={() => decidir("descartar")} className={`rounded-md border border-border-control px-2.5 py-1 text-xs ${anilloFoco}`}>
                    Descartar (no es un gasto nuestro)
                  </button>
                </>
              ) : (
                <button type="button" onClick={() => decidir("reabrir")} className={`rounded-md border border-border-control px-2.5 py-1 text-xs ${anilloFoco}`}>
                  Volver a «Por revisar»
                </button>
              )}
            </div>
          </div>
        </fieldset>
      ) : (
        <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
          Ya está en el libro{f.automatica ? " (entró sola por su suscripción)" : ""}. Para corregirla, ábrela en Libro de movimientos.
        </p>
      )}
    </aside>
  );
}
