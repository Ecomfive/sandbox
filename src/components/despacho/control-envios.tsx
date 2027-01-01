"use client";

import { formatoFecha } from "@/lib/dia-panama";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useState, useTransition, type ReactNode } from "react";
import { agregarAjuste, anularFirma, enviarSemana, guardarDatosDelivery, guardarNota, quitarAjuste, quitarComprobantePago, reabrirSemana, registrarRepartidorNuevo, revisarFallido, subirComprobantePago } from "@/app/(app)/despacho-ciudad/control/actions";
import { detalleFila } from "@/app/(app)/despacho-ciudad/actions";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { diaConNombre, diaCorto, FORMAS_PAGO_RECIBO, nombreTienda, sinTiendaDe, textoExtras, textoLinea, type DiaControl, type FallidoRevision, type Ajuste, type FormaPagoRecibo, type ResumenDelivery, type totalesSemana } from "@/lib/despacho/control-envios";
import { plata, sumarDias } from "@/lib/despacho/panel-repartidor";
import { useListasEspacio } from "@/components/espacio-contexto";
import { comprimirFoto } from "@/lib/imagen/comprimir-foto";
import { MAX_COMPROBANTES_PAGO, type ComprobantePago } from "@/lib/despacho/comprobantes-pago";

// Envíos Delivery › Control de envíos (25 nov 2026), como las pantallas 2 y 7 del prototipo aprobado: la tabla de la semana por delivery, el selector
// para trabajar uno por uno (día por día, cómo se calcula, propinas, ajustes, nota y sus datos del recibo) y los recibos firmados del mes.

export interface FilaControl extends ResumenDelivery {
  semanaId: string | null;
  estado: "abierta" | "enviada" | "firmada";
  ajustesLista: Ajuste[];
  nota: string;
  comprobantesPago: ComprobantePago[];
  firmadaEn: string | null;
  anulados: number;
  datos: { nombreCompleto: string; cedula: string; formaPago: FormaPagoRecibo; activo: boolean } | null;
}

interface Recibo {
  id: string;
  semana: string;
  delivery: string;
  total: number | null;
  estado: "abierta" | "enviada" | "firmada";
  firmadaEn: string | null;
  pdf: boolean;
}

const claveDe = (f: FilaControl) => f.deliveryId ?? `c:${f.nombre}`;
const fechaHora = (iso: string) =>
  formatoFecha(iso, "es-PA", { timeZone: "America/Panama", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).replace(",", " ·");
const chip = "rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap";
const ESTADOS = {
  abierta: ["Semana abierta", "bg-primario-suave text-primario"],
  enviada: ["Por firmar", "bg-warning-soft text-warning"],
  firmada: ["Firmado", "bg-success-soft text-success"],
} as const;
const campo = "min-h-9 rounded-md border border-border-control bg-card px-2 text-[13px]";
const botonSec = `inline-flex min-h-9 items-center justify-center rounded-lg border border-border bg-card px-3 text-[13px] font-semibold text-foreground-soft hover:bg-muted disabled:opacity-60 ${anilloFoco}`;
const botonPri = `inline-flex min-h-9 items-center justify-center rounded-lg bg-primario px-3.5 text-[13px] font-bold text-white disabled:opacity-60 ${anilloFoco}`;

export function ControlEnvios(p: {
  jueves: string;
  fin: string;
  actual: string;
  terminada: boolean;
  filas: FilaControl[];
  tiendas: string[];
  /** Las tiendas a las que se les puede poner una propina o un ajuste. */
  tiendasAjuste: string[];
  totales: ReturnType<typeof totalesSemana>;
  elegido: string | null;
  mes: string;
  recibos: Recibo[];
  puedeEscribir: boolean;
}) {
  const { principal } = useListasEspacio();
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [pendiente, empezar] = useTransition();
  const [sel, setSel] = useState(() => p.filas.find((f) => claveDe(f) === p.elegido) ?? p.filas.find((f) => !f.prueba && f.asignados > 0) ?? p.filas[0]);
  const actual = p.filas.find((f) => claveDe(f) === (sel ? claveDe(sel) : "")) ?? p.filas[0];
  const correr = (accion: () => Promise<{ error?: string; aviso?: string }>, ok: string) =>
    empezar(async () => {
      const r = await accion();
      if (r.error) return mostrarToast(r.error, "destructive");
      mostrarToast(r.aviso ?? ok);
      router.refresh();
    });
  const enCurso = p.jueves === p.actual;
  // Las propinas y los ajustes van dentro de su tienda; la columna aparte sale solo si queda alguno sin tienda (los de antes del 31 dic 2026).
  const conSinTienda = p.filas.some((f) => sinTiendaDe(f) !== 0);
  const porMandar = p.filas.filter((f) => f.deliveryId && f.estado === "abierta" && !f.prueba && (f.asignados > 0 || f.ajustesLista.length)).length;
  // Repartidores nuevos (28 dic 2026, pedido de María José): un nombre de Envíos Delivery que no es de ningún delivery registrado sale con aviso arriba.
  const nuevos = p.filas.filter((f) => !f.deliveryId && !f.prueba && f.asignados > 0);
  const registrados = p.filas.filter((f) => f.deliveryId && !f.prueba);

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/despacho-ciudad/control?semana=${sumarDias(p.jueves, -7)}`} aria-label="Semana anterior" className={`${botonSec} w-9 px-0 text-base`}>
          ‹
        </Link>
        <span className="inline-flex min-h-9 items-center rounded-lg border border-primario bg-primario-suave px-3 text-[13px] font-semibold text-primario">
          Semana jue {diaCorto(p.jueves)} – mié {diaCorto(p.fin)}/{p.fin.slice(0, 4)}
        </span>
        {enCurso ? (
          <span className={`${botonSec} w-9 px-0 text-base opacity-40`} aria-hidden="true">
            ›
          </span>
        ) : (
          <Link href={`/despacho-ciudad/control?semana=${sumarDias(p.jueves, 7)}`} aria-label="Semana siguiente" className={`${botonSec} w-9 px-0 text-base`}>
            ›
          </Link>
        )}
        <span className={`${chip} bg-primario-suave text-primario`}>{enCurso ? "En curso · solo cuenta pedidos cerrados" : p.terminada ? "Terminada · se paga el jueves" : "Abierta"}</span>
        <span className="ml-auto flex flex-wrap gap-2">
          <a href={`/despacho-ciudad/control/excel?semana=${p.jueves}`} className={botonSec}>
            Descargar Excel
          </a>
          {p.puedeEscribir && (
            <button
              type="button"
              disabled={pendiente || !p.terminada || porMandar === 0}
              title={!p.terminada ? "La semana se cierra a partir del jueves" : porMandar === 0 ? "No queda ninguna semana abierta por mandar" : undefined}
              onClick={() => correr(() => enviarSemana(p.jueves, null), "Semana mandada.")}
              className={botonPri}
            >
              Cerrar semana y enviar a los repartidores{porMandar ? ` (${porMandar})` : ""}
            </button>
          )}
        </span>
      </div>

      {nuevos.length > 0 && <AvisoNuevos nuevos={nuevos} registrados={registrados} puedeEscribir={p.puedeEscribir} pendiente={pendiente} correr={correr} />}

      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
        <Cifra titulo="Entregados (con compartidas, fuera de ruta, cambios y retiros)" valor={String(p.totales.entregados + p.totales.compartidas + p.totales.fueraRuta + p.totales.cambios + p.totales.retiros)} />
        <Cifra titulo="Fallidos con evidencia" valor={String(p.totales.fallidos)} />
        <Cifra titulo={principal ? "A pagar · Oceans" : "A pagar"} valor={plata(p.totales.totalOceans)} fuerte />
        {principal && <Cifra titulo="Paga ClickSi (aparte)" valor={plata(p.totales.clicksi)} />}
      </div>

      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full min-w-[900px] border-collapse text-[13px]">
          <thead>
            <tr className="bg-muted/50 text-right text-xs text-muted-foreground">
              <th scope="col" className="px-2.5 py-2 text-left font-semibold">
                Repartidor
              </th>
              <th scope="col" className="px-2 py-2 font-semibold">
                Entregados
              </th>
              <th scope="col" className="px-2 py-2 font-semibold">
                Cambios y compl.
              </th>
              <th scope="col" className="px-2 py-2 font-semibold">
                Retiros
              </th>
              <th scope="col" className="px-2 py-2 font-semibold">
                Fallidos
              </th>
              {p.tiendas.map((t) => (
                <th key={t} scope="col" className="px-2 py-2 font-semibold">
                  {nombreTienda(t)}
                </th>
              ))}
              {conSinTienda && (
                <th scope="col" className="px-2 py-2 font-semibold" title="Propinas y ajustes que no dicen de qué tienda son">
                  Sin tienda
                </th>
              )}
              <th scope="col" className="px-2 py-2 font-semibold text-primario">
                {principal ? "Total Oceans" : "Total"}
              </th>
              {principal && (
                <th scope="col" className="px-2 py-2 font-semibold">
                  ClickSi
                </th>
              )}
              <th scope="col" className="px-2.5 py-2 text-left font-semibold">
                Recibo
              </th>
            </tr>
          </thead>
          <tbody>
            {p.filas.map((f) => {
              const activa = actual && claveDe(f) === claveDe(actual);
              const [texto, clase] = f.deliveryId ? ESTADOS[f.estado] : ["Sin registrar", "bg-destructive-soft text-destructive"];
              return (
                <tr key={claveDe(f)} className={`border-t border-border/60 text-right ${activa ? "bg-primario-suave/40" : ""} ${f.prueba ? "text-muted-foreground" : ""}`}>
                  <td className="px-2.5 py-2 text-left">
                    <button type="button" onClick={() => setSel(f)} className={`text-left font-semibold hover:text-primario ${anilloFoco}`}>
                      {f.nombre}
                      {f.prueba && " (prueba)"}
                    </button>
                    <br />
                    <span className="text-[11px] text-muted-foreground">
                      {f.couriers.join(" + ")} · {plata(f.tarifas.entrega)} / {plata(f.tarifas.cambio)}
                    </span>
                    {(f.fallidosPorAprobar ?? 0) > 0 && (
                      <span className="ml-1.5 rounded-full bg-warning-soft px-1.5 py-0.5 text-[11px] font-semibold text-warning">
                        {f.fallidosPorAprobar} fallido{f.fallidosPorAprobar === 1 ? "" : "s"} por aprobar
                      </span>
                    )}
                  </td>
                  <td className="px-2 py-2" title={f.compartidas || f.fueraRuta ? `${f.entregados} entregas + ${f.compartidas ?? 0} pedidos compartidos + ${f.fueraRuta ?? 0} fuera de ruta` : undefined}>
                    {f.entregados + (f.compartidas ?? 0) + (f.fueraRuta ?? 0)}
                  </td>
                  <td className="px-2 py-2">{f.cambios}</td>
                  <td className="px-2 py-2">{f.retiros}</td>
                  <td className="px-2 py-2">{f.fallidos}</td>
                  {p.tiendas.map((t) => (
                    <td key={t} className="px-2 py-2">
                      {f.porTienda[t] ? plata(f.porTienda[t]) : "—"}
                      <DeMas texto={textoExtras(f.extras?.[t])} />
                    </td>
                  ))}
                  {conSinTienda && <td className="px-2 py-2">{sinTiendaDe(f) ? plata(sinTiendaDe(f)) : "—"}</td>}
                  <td className="px-2 py-2 font-bold text-primario">{plata(f.totalOceans)}</td>
                  {principal && (
                    <td className="px-2 py-2">
                      {plata(f.clicksi)}
                      <DeMas texto={textoExtras(f.extras?.CLICKSI)} />
                    </td>
                  )}
                  <td className="px-2.5 py-2 text-left">
                    <span className={`${chip} ${clase}`}>{texto}</span>
                  </td>
                </tr>
              );
            })}
            <tr className="border-t-2 border-border bg-muted/50 text-right font-bold">
              <td className="px-2.5 py-2 text-left">Total</td>
              <td className="px-2 py-2">{p.totales.entregados}</td>
              <td className="px-2 py-2">{p.totales.cambios}</td>
              <td className="px-2 py-2">{p.totales.retiros}</td>
              <td className="px-2 py-2">{p.totales.fallidos}</td>
              {p.tiendas.map((t) => (
                <td key={t} className="px-2 py-2">
                  {plata(p.totales.porTienda[t] ?? 0)}
                </td>
              ))}
              {conSinTienda && <td className="px-2 py-2">{p.totales.sinTienda ? plata(p.totales.sinTienda) : "—"}</td>}
              <td className="px-2 py-2 text-primario">{plata(p.totales.totalOceans)}</td>
              {principal && <td className="px-2 py-2">{plata(p.totales.clicksi)}</td>}
              <td />
            </tr>
          </tbody>
        </table>
      </div>
      <p className="m-0 -mt-2 text-xs text-muted-foreground">El usuario de prueba sale para probar la app, pero no suma en los totales.</p>

      {actual && <Detalle key={claveDe(actual)} f={actual} filas={p.filas} tiendas={p.tiendasAjuste} onElegir={setSel} jueves={p.jueves} terminada={p.terminada} puedeEscribir={p.puedeEscribir} pendiente={pendiente} correr={correr} />}

      <Recibos mes={p.mes} recibos={p.recibos} jueves={p.jueves} puedeEscribir={p.puedeEscribir} pendiente={pendiente} correr={correr} />
    </>
  );
}

/** «incluye $2.00 de propinas», en letra pequeña debajo del monto. */
function DeMas({ texto }: { texto: string }) {
  return texto ? <span className="block text-[11px] font-normal whitespace-nowrap text-muted-foreground">{texto}</span> : null;
}

function Cifra({ titulo, valor, fuerte }: { titulo: string; valor: string; fuerte?: boolean }) {
  return (
    <div className={`flex flex-col gap-0.5 rounded-xl border px-3 py-2.5 ${fuerte ? "border-primario/30 bg-primario-suave" : "border-border bg-card"}`}>
      <span className={`text-xs ${fuerte ? "text-primario" : "text-muted-foreground"}`}>{titulo}</span>
      <b className={`text-xl ${fuerte ? "text-primario" : ""}`}>{valor}</b>
    </div>
  );
}

type Correr = (accion: () => Promise<{ error?: string; aviso?: string }>, ok: string) => void;

/** El delivery elegido: día por día, cómo se calcula (con propinas), ajustes y nota, y sus datos del recibo. */
function Detalle(p: { f: FilaControl; filas: FilaControl[]; tiendas: string[]; onElegir: (f: FilaControl) => void; jueves: string; terminada: boolean; puedeEscribir: boolean; pendiente: boolean; correr: Correr }) {
  const { principal } = useListasEspacio();
  const { f } = p;
  const abierta = f.estado === "abierta";
  const editable = p.puedeEscribir && !!f.deliveryId && abierta;
  // La nota se puede escribir también con la semana ya mandada: no va en el recibo.
  const anotable = p.puedeEscribir && !!f.deliveryId;
  const [propina, setPropina] = useState<{ monto: string; tienda: string } | null>(null);
  const [ajuste, setAjuste] = useState<{ monto: string; motivo: string; tienda: string } | null>(null);
  const fichas = f.fichas ?? [];
  const [nota, setNota] = useState(f.nota);
  const [anular, setAnular] = useState<string | null>(null);
  return (
    <section aria-labelledby="t-detalle" className="flex flex-col gap-3 rounded-xl border border-primario/30 px-4 py-3.5">
      {(f.fallidosLista ?? []).length > 0 && <Fallidos key={claveDe(f)} lista={f.fallidosLista} editable={p.puedeEscribir && abierta} pendiente={p.pendiente} correr={p.correr} />}
      <div className="flex flex-wrap items-center gap-1.5">
        <b id="t-detalle" className="mr-1.5 text-sm">
          Detalle del delivery:
        </b>
        {p.filas.map((x) => {
          const activo = claveDe(x) === claveDe(f);
          return (
            <button
              key={claveDe(x)}
              type="button"
              aria-pressed={activo}
              onClick={() => p.onElegir(x)}
              className={`min-h-8 rounded-full px-3 text-[13px] ${anilloFoco} ${activo ? "border-2 border-primario bg-primario-suave font-semibold text-primario" : "border border-border bg-card font-medium text-foreground-soft hover:bg-muted"}`}
            >
              {x.nombre}
              {x.prueba ? " (prueba)" : ""}
            </button>
          );
        })}
      </div>
      <div className="grid gap-5 lg:grid-cols-2 2xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,0.9fr)]">
        <div className="flex min-w-0 flex-col gap-2 overflow-x-auto lg:col-span-2 2xl:col-span-1">
          <b className="text-sm">
            {f.nombre} · día por día{fichas.length > 1 ? ", por ficha" : ""}
          </b>
          <table className="w-full border-collapse text-[13px] [&_td]:px-1 [&_th]:px-1">
            <thead>
              <tr className="text-right text-xs text-muted-foreground">
                <th scope="col" className="py-1 text-left font-semibold">
                  Día
                </th>
                <th scope="col" className="py-1 font-semibold">
                  Asignados
                </th>
                <th scope="col" className="py-1 font-semibold">
                  Entregados
                </th>
                <th scope="col" className="py-1 font-semibold" title="Pedidos de entregas compartidas (un viaje con dos o tres pedidos)">
                  Compart.
                </th>
                <th scope="col" className="py-1 font-semibold">
                  Fuera de ruta
                </th>
                <th scope="col" className="py-1 font-semibold">
                  Cambios y compl.
                </th>
                <th scope="col" className="py-1 font-semibold">
                  Fallidos
                </th>
                <th scope="col" className="py-1 font-semibold">
                  Retiros
                </th>
                <th scope="col" className="py-1 font-semibold">
                  Propinas
                </th>
                <th scope="col" className="py-1 font-semibold">
                  Pago
                </th>
              </tr>
            </thead>
            <tbody>
              {f.dias.length ? (
                f.dias.map((d) => (
                  <Fragment key={d.dia}>
                    <FilaDia titulo={diaConNombre(d.dia)} d={d} />
                    {/* Con varias fichas (Deimibel), cada día se separa por ficha: el pago sigue siendo uno. */}
                    {fichas.map((x) => {
                      const suyo = x.dias.find((y) => y.dia === d.dia);
                      return suyo ? <FilaDia key={x.courier} titulo={x.titulo} d={suyo} ficha /> : null;
                    })}
                  </Fragment>
                ))
              ) : (
                <tr>
                  <td colSpan={10} className="py-2 text-muted-foreground">
                    Sin pedidos esta semana.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {(f.pospuestos > 0 || f.fallidosSinEvidencia > 0 || f.enRuta > 0) && (
            <p className="m-0 text-xs text-muted-foreground">
              No se pagan: {f.pospuestos} pospuestos, {f.fallidosSinEvidencia} fallidos sin foto{f.enRuta ? ` y ${f.enRuta} sin cerrar` : ""}.
            </p>
          )}
        </div>

        <div className="flex flex-col gap-1.5 text-[13px]">
          {fichas.length > 1 && (
            <>
              <b className="text-sm">Por ficha</b>
              {fichas.map((x) => (
                <Linea
                  key={x.courier}
                  texto={
                    <>
                      {x.titulo}
                      <span className="block text-[11px] text-muted-foreground">
                        {[...Object.entries(x.porTienda), ...(x.clicksi ? [["CLICKSI", x.clicksi] as const] : [])].map(([t, m]) => `${nombreTienda(t)} ${plata(m)}`).join(" · ") || "Sin pedidos pagados"}
                      </span>
                    </>
                  }
                  valor={plata(x.total)}
                />
              ))}
            </>
          )}
          <b className="text-sm">Cómo se calcula</b>
          {f.lineas.map((l) => (
            <Linea key={l.concepto} texto={textoLinea(l)} valor={plata(l.total)} />
          ))}
          <Linea
            texto={
              <>
                Propinas
                {editable && propina === null && (
                  <button type="button" onClick={() => setPropina({ monto: "", tienda: "" })} className={`ml-1.5 min-h-7 rounded-md border border-dashed border-primario/60 bg-card px-2 text-xs font-semibold text-primario ${anilloFoco}`}>
                    + Agregar
                  </button>
                )}
              </>
            }
            valor={plata(f.propinas)}
          />
          {(f.propinasMonday ?? 0) > 0 && <span className="text-xs text-muted-foreground">Incluye {plata(f.propinasMonday)} de propinas anotadas en Envíos Delivery («$2 PROPINA»).</span>}
          {(f.propinasSinMonto ?? 0) > 0 && (
            <span className="text-xs font-semibold text-warning">
              {f.propinasSinMonto} pedido{f.propinasSinMonto === 1 ? "" : "s"} con la etiqueta PROPINAS sin monto en el comentario: por revisar.
            </span>
          )}
          {propina !== null && (
            <form
              className="flex flex-wrap gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                p.correr(async () => {
                  const r = await agregarAjuste(f.deliveryId!, p.jueves, "propina", propina.monto, "", propina.tienda);
                  if (!r.error) setPropina(null);
                  return r;
                }, "Propina agregada.");
              }}
            >
              <label className="sr-only" htmlFor="propina">
                Monto de la propina
              </label>
              <input id="propina" inputMode="decimal" autoFocus placeholder="$0.00" value={propina.monto} onChange={(e) => setPropina({ ...propina, monto: e.target.value })} className={`${campo} w-24`} />
              <ElegirTienda id="propina-tienda" tiendas={p.tiendas} valor={propina.tienda} onCambio={(tienda) => setPropina({ ...propina, tienda })} />
              <button type="submit" disabled={p.pendiente || !propina.monto.trim() || !propina.tienda} className={botonPri}>
                Agregar
              </button>
              <button type="button" onClick={() => setPropina(null)} className={botonSec}>
                Cancelar
              </button>
            </form>
          )}
          {f.ajustes !== 0 && <Linea texto="Ajustes" valor={plata(f.ajustes)} />}
          {(textoExtras(f.extras?.CLICKSI) || sinTiendaDe(f) !== 0) && (
            <span className="text-xs text-muted-foreground">
              {[textoExtras(f.extras?.CLICKSI) && `ClickSi ${textoExtras(f.extras?.CLICKSI)}.`, sinTiendaDe(f) !== 0 && `${plata(sinTiendaDe(f))} no dicen de qué tienda son.`].filter(Boolean).join(" ")}
            </span>
          )}
          <Linea texto="Total de la semana" valor={plata(f.totalOceans + f.clicksi)} borde />
          <Linea texto={principal ? "Paga Oceans (Oferfy, Kenku, Nuvo)" : "Total a pagar"} valor={plata(f.totalOceans)} morado />
          {principal && <Linea texto="Paga ClickSi" valor={plata(f.clicksi)} />}
          <span className="text-xs text-muted-foreground">
            Tarifas de {f.nombre}: entrega y fallido con evidencia {plata(f.tarifas.entrega)} · cambio, complemento y retiro {plata(f.tarifas.cambio)} · fuera de ruta{" "}
            {plata(f.tarifas.fueraRuta ?? 4)} · entrega compartida: la de entrega repartida entre los pedidos ({plata(Math.round((f.tarifas.entrega / 2) * 100) / 100)} cada uno si son dos). Se cambian en sus datos, abajo.
          </span>
        </div>

        <div className="flex flex-col gap-2 text-[13px]">
          <b className="text-sm">Propinas, ajustes y nota</b>
          {f.ajustesLista.length > 0 && (
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              {f.ajustesLista.map((a, i) => (
                <li key={`${i}-${a.motivo}`} className="flex items-center justify-between gap-2 rounded-md bg-muted/50 px-2 py-1">
                  <span>
                    {a.tipo === "propina" ? (a.motivo === "Propina" ? "Propina" : `Propina ${a.motivo}`) : a.motivo} · {a.tienda ? nombreTienda(a.tienda) : <span className="font-semibold text-warning">sin tienda</span>} · <b>{plata(a.monto)}</b>
                  </span>
                  {editable && (
                    <button
                      type="button"
                      disabled={p.pendiente}
                      onClick={() => p.correr(() => quitarAjuste(f.deliveryId!, p.jueves, i), "Quitado.")}
                      className={`text-xs font-medium text-destructive ${anilloFoco}`}
                    >
                      Quitar
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {editable &&
            (ajuste === null ? (
              <button type="button" onClick={() => setAjuste({ monto: "", motivo: "", tienda: "" })} className={`min-h-9 rounded-lg border border-dashed border-primario/60 bg-card text-[13px] font-semibold text-primario ${anilloFoco}`}>
                + Agregar ajuste (+ o −)
              </button>
            ) : (
              <form
                className="flex flex-col gap-1.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  p.correr(async () => {
                    const r = await agregarAjuste(f.deliveryId!, p.jueves, "ajuste", ajuste.monto, ajuste.motivo, ajuste.tienda);
                    if (!r.error) setAjuste(null);
                    return r;
                  }, "Ajuste agregado.");
                }}
              >
                <span className="text-xs text-muted-foreground">Reconocimiento, descuento de préstamo o pago retenido. Con − si descuenta. Suma o resta dentro de su tienda.</span>
                <div className="flex flex-wrap gap-1.5">
                  <label className="sr-only" htmlFor="aj-monto">
                    Monto
                  </label>
                  <input id="aj-monto" inputMode="decimal" placeholder="-50" value={ajuste.monto} onChange={(e) => setAjuste({ ...ajuste, monto: e.target.value })} className={`${campo} w-24`} />
                  <ElegirTienda id="aj-tienda" tiendas={p.tiendas} valor={ajuste.tienda} onCambio={(tienda) => setAjuste({ ...ajuste, tienda })} />
                  <label className="sr-only" htmlFor="aj-motivo">
                    Motivo
                  </label>
                  <input id="aj-motivo" placeholder="Motivo" maxLength={200} value={ajuste.motivo} onChange={(e) => setAjuste({ ...ajuste, motivo: e.target.value })} className={`${campo} min-w-0 flex-1`} />
                </div>
                <div className="flex gap-1.5">
                  <button type="submit" disabled={p.pendiente || !ajuste.monto.trim() || !ajuste.motivo.trim() || !ajuste.tienda} className={botonPri}>
                    Agregar
                  </button>
                  <button type="button" onClick={() => setAjuste(null)} className={botonSec}>
                    Cancelar
                  </button>
                </div>
              </form>
            ))}
          <label className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-foreground-soft">Nota para el repartidor (la ve en esta semana, en Mis pagos)</span>
            <textarea
              rows={3}
              value={nota}
              disabled={!anotable}
              maxLength={1500}
              onChange={(e) => setNota(e.target.value)}
              placeholder="Ej. En unos minutos se te envía el comprobante del pago."
              className="resize-none rounded-md border border-border-control px-2 py-1.5 text-[13px] disabled:bg-muted/40"
            />
          </label>
          {anotable && nota !== f.nota && (
            <button type="button" disabled={p.pendiente} onClick={() => p.correr(() => guardarNota(f.deliveryId!, p.jueves, nota), "Nota guardada.")} className={botonSec}>
              Guardar nota
            </button>
          )}
          {f.deliveryId && <ComprobantesPago id={f.deliveryId} semanaId={f.semanaId} jueves={p.jueves} lista={f.comprobantesPago} puedeEscribir={p.puedeEscribir} pendiente={p.pendiente} correr={p.correr} />}
          {!f.deliveryId && <p className="m-0 text-xs text-destructive">«{f.nombre}» no es de ningún delivery registrado: pídele a un administrador que lo sume a sus nombres.</p>}
        </div>
      </div>

      {f.deliveryId && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
          <span className={`${chip} ${ESTADOS[f.estado][1]}`}>{ESTADOS[f.estado][0]}</span>
          {f.estado === "firmada" && f.firmadaEn && <span className="text-xs text-muted-foreground">Firmado el {fechaHora(f.firmadaEn)}</span>}
          {f.anulados > 0 && <span className="text-xs text-muted-foreground">· {f.anulados} firma(s) anulada(s), guardadas</span>}
          <span className="ml-auto flex flex-wrap gap-2">
            {f.estado === "firmada" && f.semanaId && (
              <a href={`/despacho-ciudad/control/recibo/${f.semanaId}`} target="_blank" rel="noreferrer" className={botonSec}>
                Ver recibo firmado
              </a>
            )}
            {p.puedeEscribir && f.estado === "abierta" && (p.terminada || f.prueba) && (
              <button type="button" disabled={p.pendiente} onClick={() => p.correr(() => enviarSemana(p.jueves, f.deliveryId), "Semana mandada.")} className={botonPri}>
                Mandar solo a {f.nombre}
              </button>
            )}
            {p.puedeEscribir && f.estado === "enviada" && f.semanaId && (
              <button type="button" disabled={p.pendiente} onClick={() => p.correr(() => reabrirSemana(f.semanaId!), "Semana abierta otra vez.")} className={botonSec}>
                Volver a abrir para corregir
              </button>
            )}
            {p.puedeEscribir && f.estado === "firmada" && f.semanaId && anular === null && (
              <button type="button" onClick={() => setAnular("")} className={botonSec}>
                Anular firma para corregir
              </button>
            )}
          </span>
          {anular !== null && f.semanaId && (
            <form
              className="flex w-full flex-wrap gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                p.correr(() => anularFirma(f.semanaId!, anular), "Firma anulada: el recibo anterior queda guardado.");
              }}
            >
              <label className="sr-only" htmlFor="anular">
                Por qué se anula
              </label>
              <input id="anular" autoFocus placeholder="Por qué se anula (queda anotado)" value={anular} onChange={(e) => setAnular(e.target.value)} className={`${campo} min-w-[16rem] flex-1`} />
              <button type="submit" disabled={p.pendiente} className={botonPri}>
                Anular
              </button>
              <button type="button" onClick={() => setAnular(null)} className={botonSec}>
                Cancelar
              </button>
            </form>
          )}
        </div>
      )}

      {f.deliveryId && f.datos && <DatosRecibo key={f.deliveryId} id={f.deliveryId} datos={f.datos} tarifas={f.tarifas} puedeEscribir={p.puedeEscribir} pendiente={p.pendiente} correr={p.correr} />}
    </section>
  );
}

/** Un día (o una ficha dentro del día) de la tabla del detalle. */
function FilaDia({ titulo, d, ficha = false }: { titulo: string; d: DiaControl; ficha?: boolean }) {
  const celda = ficha ? "pb-1.5" : "py-1.5";
  return (
    <tr className={`text-right ${ficha ? "text-xs text-muted-foreground" : "border-t border-border/60"}`}>
      <td className={`${celda} text-left whitespace-nowrap ${ficha ? "!pl-4" : ""}`}>{titulo}</td>
      <td className={celda}>{d.asignados}</td>
      <td className={celda}>{d.entregados}</td>
      <td className={celda}>{d.compartidas ?? 0}</td>
      <td className={celda}>{d.fueraRuta ?? 0}</td>
      <td className={celda}>{d.cambios}</td>
      <td className={celda}>{d.fallidos}</td>
      <td className={celda}>{d.retiros}</td>
      <td className={celda}>{d.propinas ? plata(d.propinas) : "—"}</td>
      <td className={`${celda} ${ficha ? "" : "font-semibold"}`}>{plata(d.pago)}</td>
    </tr>
  );
}

function ElegirTienda({ id, tiendas, valor, onCambio }: { id: string; tiendas: string[]; valor: string; onCambio: (t: string) => void }) {
  return (
    <>
      <label className="sr-only" htmlFor={id}>
        Tienda
      </label>
      <select id={id} value={valor} onChange={(e) => onCambio(e.target.value)} className={`${campo} w-32`}>
        <option value="">¿Qué tienda?</option>
        {tiendas.map((t) => (
          <option key={t} value={t}>
            {nombreTienda(t)}
          </option>
        ))}
      </select>
    </>
  );
}

/** El comprobante de lo que se le pagó en la semana (31 dic 2026, pedido de María José): el delivery lo ve en Mis pagos, en esa misma semana. */
function ComprobantesPago(p: { id: string; semanaId: string | null; jueves: string; lista: ComprobantePago[]; puedeEscribir: boolean; pendiente: boolean; correr: Correr }) {
  return (
    <div className="flex flex-col gap-1.5 border-t border-border pt-2">
      <b className="text-sm">Comprobante de pago</b>
      {p.lista.map((c, i) => (
        <span key={c.ruta} className="flex items-center justify-between gap-2 rounded-md bg-muted/50 px-2 py-1">
          <span className="min-w-0">
            <a href={`/despacho-ciudad/control/comprobante/${p.semanaId}?n=${i}`} target="_blank" rel="noreferrer" className="block truncate font-semibold text-primario">
              {c.nombre}
            </a>
            <span className="text-[11px] text-muted-foreground">
              {c.por}
              {c.en ? ` · ${fechaHora(c.en)}` : ""}
            </span>
          </span>
          {p.puedeEscribir && (
            <button type="button" disabled={p.pendiente} onClick={() => p.correr(() => quitarComprobantePago(p.id, p.jueves, c.ruta), "Comprobante quitado.")} className={`text-xs font-medium text-destructive ${anilloFoco}`}>
              Quitar
            </button>
          )}
        </span>
      ))}
      {p.lista.length === 0 && <span className="text-xs text-muted-foreground">Todavía no hay ninguno. Al subirlo, el delivery lo ve en su app, en esta semana.</span>}
      {p.puedeEscribir && p.lista.length < MAX_COMPROBANTES_PAGO && (
        <label className={`inline-flex min-h-9 cursor-pointer items-center justify-center rounded-lg border border-dashed border-primario/60 bg-card text-[13px] font-semibold text-primario focus-within:ring-2 focus-within:ring-primario ${p.pendiente ? "opacity-60" : ""}`}>
          {p.pendiente ? "Guardando…" : "+ Subir comprobante (foto o PDF)"}
          <input
            type="file"
            accept="image/*,application/pdf"
            disabled={p.pendiente}
            className="sr-only"
            onChange={(e) => {
              const archivo = e.target.files?.[0];
              e.target.value = "";
              if (!archivo) return;
              p.correr(async () => {
                const datos = new FormData();
                datos.set("archivo", await comprimirFoto(archivo));
                return subirComprobantePago(p.id, p.jueves, datos).catch(() => ({ error: "No se pudo subir. Si es un PDF, prueba con uno más liviano (hasta 1 MB) o con una foto." }));
              }, "Comprobante subido: el delivery ya lo ve en su app.");
            }}
          />
        </label>
      )}
    </div>
  );
}

/**
 * Los fallidos con evidencia de la semana (28 dic 2026, pedido de María José): se pagan solo aprobados. «No aprobar» pide el motivo; queda quién decidió y el
 * repartidor lo ve en su panel. Las fotos se abren aquí mismo.
 */
function Fallidos(p: { lista: FallidoRevision[]; editable: boolean; pendiente: boolean; correr: Correr }) {
  const [motivo, setMotivo] = useState<{ itemId: string; texto: string } | null>(null);
  const [fotos, setFotos] = useState<{ itemId: string; urls: { url: string; nombre: string }[] } | null>(null);
  const porAprobar = p.lista.filter((x) => x.revision === null).length;
  async function verFotos(itemId: string) {
    if (fotos?.itemId === itemId) return setFotos(null);
    const r = await detalleFila(itemId);
    if ("error" in r) return setFotos({ itemId, urls: [] });
    setFotos({ itemId, urls: r.comprobantes.map((a) => ({ url: a.url, nombre: a.nombre })) });
  }
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-border px-3 py-2.5 text-[13px]">
      <b className="text-sm">
        Fallidos con evidencia {porAprobar > 0 ? <span className="text-warning">· {porAprobar} por aprobar (la semana no se cierra con ellos)</span> : <span className="text-success">· todos decididos</span>}
      </b>
      {p.lista.map((x) => (
        <div key={x.itemId} className="flex flex-col gap-1 border-t border-border/60 pt-1.5 first:border-t-0 first:pt-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-20 text-muted-foreground">{diaConNombre(x.dia)}</span>
            <b>#{(x.numero ?? "").replace(/^#/, "")}</b>
            <span className="text-muted-foreground">{x.tienda ? nombreTienda(x.tienda.toUpperCase()) : "Sin tienda"}</span>
            <button type="button" onClick={() => verFotos(x.itemId)} className={`text-xs font-semibold text-primario underline-offset-2 hover:underline ${anilloFoco}`}>
              {fotos?.itemId === x.itemId ? "Ocultar fotos" : `Ver ${x.fotos} foto${x.fotos === 1 ? "" : "s"}`}
            </button>
            <span className="ml-auto flex flex-wrap items-center gap-1.5">
              {x.revision === null ? (
                <span className="rounded-full bg-warning-soft px-2 py-0.5 text-xs font-semibold text-warning">Por aprobar</span>
              ) : x.revision === "aprobado" ? (
                <span className="rounded-full bg-success-soft px-2 py-0.5 text-xs font-semibold text-success">Aprobado{x.por ? ` · ${x.por}` : ""}</span>
              ) : (
                <span className="rounded-full bg-destructive-soft px-2 py-0.5 text-xs font-semibold text-destructive">No aprobado{x.por ? ` · ${x.por}` : ""}</span>
              )}
              {p.editable && x.revision !== "aprobado" && (
                <button type="button" disabled={p.pendiente} onClick={() => p.correr(() => revisarFallido(x.itemId, "aprobado", ""), "Aprobado.")} className={botonPri}>
                  Aprobar
                </button>
              )}
              {p.editable && x.revision !== "rechazado" && (
                <button type="button" disabled={p.pendiente} onClick={() => setMotivo({ itemId: x.itemId, texto: "" })} className={botonSec}>
                  No aprobar
                </button>
              )}
              {p.editable && x.revision !== null && (
                <button type="button" disabled={p.pendiente} onClick={() => p.correr(() => revisarFallido(x.itemId, null, ""), "Vuelve a por aprobar.")} className={`${botonSec} px-2`}>
                  Deshacer
                </button>
              )}
            </span>
          </div>
          {x.comentario && <span className="text-xs text-muted-foreground">Lo que anotó: {x.comentario}</span>}
          {x.revision === "rechazado" && x.motivo && <span className="text-xs text-destructive">Motivo: {x.motivo}</span>}
          {motivo?.itemId === x.itemId && (
            <form
              className="flex flex-wrap gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                p.correr(async () => {
                  const r = await revisarFallido(x.itemId, "rechazado", motivo.texto);
                  if (!r.error) setMotivo(null);
                  return r;
                }, "No aprobado.");
              }}
            >
              <label className="sr-only" htmlFor={`motivo-${x.itemId}`}>
                Por qué no se aprueba
              </label>
              <input id={`motivo-${x.itemId}`} autoFocus maxLength={300} placeholder="Por qué no se aprueba (lo ve el repartidor)" value={motivo.texto} onChange={(e) => setMotivo({ itemId: x.itemId, texto: e.target.value })} className={`${campo} min-w-64 flex-1`} />
              <button type="submit" disabled={p.pendiente || !motivo.texto.trim()} className={botonPri}>
                Guardar
              </button>
              <button type="button" onClick={() => setMotivo(null)} className={botonSec}>
                Cancelar
              </button>
            </form>
          )}
          {fotos?.itemId === x.itemId && (
            <span className="flex flex-wrap gap-2">
              {fotos.urls.length ? (
                fotos.urls.map((u, i) => (
                  <a key={u.url} href={u.url} target="_blank" rel="noreferrer" className="text-xs font-semibold text-primario underline">
                    Foto {i + 1}
                  </a>
                ))
              ) : (
                <span className="text-xs text-muted-foreground">No se pudieron abrir las fotos.</span>
              )}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

/** El aviso de repartidores nuevos: cada nombre se registra como delivery nuevo o se suma a uno que ya existe (otra zona del mismo repartidor). */
function AvisoNuevos(p: { nuevos: FilaControl[]; registrados: FilaControl[]; puedeEscribir: boolean; pendiente: boolean; correr: Correr }) {
  const [destino, setDestino] = useState<Record<string, string>>({});
  return (
    <section className="flex flex-col gap-2 rounded-xl border border-warning/40 bg-warning-soft px-3.5 py-2.5 text-[13px]">
      <b>
        {p.nuevos.length === 1 ? "Hay un repartidor nuevo" : `Hay ${p.nuevos.length} repartidores nuevos`} en Envíos Delivery sin registrar: no se le puede mandar la semana hasta registrarlo.
      </b>
      {p.nuevos.map((f) => (
        <div key={f.nombre} className="flex flex-wrap items-center gap-2">
          <span className="min-w-40 font-semibold">{f.nombre}</span>
          <span className="text-xs text-muted-foreground">
            {f.asignados} pedido{f.asignados === 1 ? "" : "s"} esta semana
          </span>
          {p.puedeEscribir && (
            <span className="ml-auto flex flex-wrap items-center gap-1.5">
              <label className="sr-only" htmlFor={`destino-${f.nombre}`}>
                Registrar a {f.nombre}
              </label>
              <select id={`destino-${f.nombre}`} value={destino[f.nombre] ?? ""} onChange={(e) => setDestino({ ...destino, [f.nombre]: e.target.value })} className={`${campo} h-8`}>
                <option value="">Repartidor nuevo (tarifas de siempre)</option>
                {p.registrados.map((r) => (
                  <option key={r.deliveryId!} value={r.deliveryId!}>
                    Es otro nombre de {r.nombre}
                  </option>
                ))}
              </select>
              <button type="button" disabled={p.pendiente} onClick={() => p.correr(() => registrarRepartidorNuevo(f.couriers[0] ?? f.nombre, destino[f.nombre] || null), "Registrado.")} className={botonPri}>
                Registrar
              </button>
            </span>
          )}
        </div>
      ))}
    </section>
  );
}

function Linea({ texto, valor, borde, morado }: { texto: ReactNode; valor: string; borde?: boolean; morado?: boolean }) {
  return (
    <span className={`flex items-center justify-between gap-2 ${borde ? "border-t border-border pt-1.5" : ""} ${morado ? "text-primario" : ""}`}>
      <span>{texto}</span>
      <b>{valor}</b>
    </span>
  );
}

/** Los datos del recibo del delivery (los completa Yiletsi) y sus tarifas. */
function DatosRecibo(p: { id: string; datos: NonNullable<FilaControl["datos"]>; tarifas: { entrega: number; cambio: number; fueraRuta?: number }; puedeEscribir: boolean; pendiente: boolean; correr: Correr }) {
  const [v, setV] = useState({
    nombreCompleto: p.datos.nombreCompleto,
    cedula: p.datos.cedula,
    formaPago: p.datos.formaPago as string,
    tarifaEntrega: p.tarifas.entrega.toFixed(2),
    tarifaCambio: p.tarifas.cambio.toFixed(2),
    tarifaFueraRuta: (p.tarifas.fueraRuta ?? 4).toFixed(2),
  });
  const falta = !p.datos.nombreCompleto || !p.datos.cedula;
  return (
    <details open={falta} className="rounded-lg border border-border px-3 py-2">
      <summary className="cursor-pointer text-[13px] font-semibold">
        Datos del recibo y tarifas {falta && <span className="ml-1 text-xs font-semibold text-warning">· falta nombre completo o cédula</span>}
      </summary>
      <form
        className="mt-2 flex flex-wrap items-end gap-2 text-[13px]"
        onSubmit={(e) => {
          e.preventDefault();
          p.correr(() => guardarDatosDelivery(p.id, v), "Datos guardados.");
        }}
      >
        <label className="flex min-w-[14rem] flex-1 flex-col gap-1">
          <span className="text-xs font-medium">Nombre completo</span>
          <input disabled={!p.puedeEscribir} maxLength={120} value={v.nombreCompleto} onChange={(e) => setV({ ...v, nombreCompleto: e.target.value })} className={campo} />
        </label>
        <label className="flex w-40 flex-col gap-1">
          <span className="text-xs font-medium">Cédula o pasaporte</span>
          <input disabled={!p.puedeEscribir} maxLength={40} value={v.cedula} onChange={(e) => setV({ ...v, cedula: e.target.value })} className={campo} />
        </label>
        <label className="flex w-36 flex-col gap-1">
          <span className="text-xs font-medium">Forma de pago</span>
          <select disabled={!p.puedeEscribir} value={v.formaPago} onChange={(e) => setV({ ...v, formaPago: e.target.value })} className={campo}>
            {Object.entries(FORMAS_PAGO_RECIBO).map(([id, nombre]) => (
              <option key={id} value={id}>
                {nombre}
              </option>
            ))}
          </select>
        </label>
        <label className="flex w-28 flex-col gap-1">
          <span className="text-xs font-medium">Entrega y fallido</span>
          <input disabled={!p.puedeEscribir} inputMode="decimal" value={v.tarifaEntrega} onChange={(e) => setV({ ...v, tarifaEntrega: e.target.value })} className={campo} />
        </label>
        <label className="flex w-32 flex-col gap-1">
          <span className="text-xs font-medium">Cambio, compl., retiro</span>
          <input disabled={!p.puedeEscribir} inputMode="decimal" value={v.tarifaCambio} onChange={(e) => setV({ ...v, tarifaCambio: e.target.value })} className={campo} />
        </label>
        <label className="flex w-28 flex-col gap-1">
          <span className="text-xs font-medium">Fuera de ruta</span>
          <input disabled={!p.puedeEscribir} inputMode="decimal" value={v.tarifaFueraRuta} onChange={(e) => setV({ ...v, tarifaFueraRuta: e.target.value })} className={campo} />
        </label>
        {p.puedeEscribir && (
          <button type="submit" disabled={p.pendiente} className={botonPri}>
            Guardar datos
          </button>
        )}
        <span className="w-full text-xs text-muted-foreground">Las tarifas nuevas cuentan para las semanas abiertas; lo ya mandado o firmado no cambia.</span>
      </form>
    </details>
  );
}

/** Los recibos del mes (pantalla 7 del prototipo): estado, firma y PDF; «Descargar todos» los junta en un PDF. */
function Recibos(p: { mes: string; recibos: Recibo[]; jueves: string; puedeEscribir: boolean; pendiente: boolean; correr: Correr }) {
  const { principal } = useListasEspacio();
  const [a, m] = p.mes.split("-").map(Number);
  const mesTexto = formatoFecha(Date.UTC(a, m - 1, 15), "es-PA", { month: "long", year: "numeric", timeZone: "UTC" });
  const otro = (n: number) => {
    const d = new Date(Date.UTC(a, m - 1 + n, 15));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  };
  const firmados = p.recibos.filter((r) => r.estado === "firmada" && r.pdf).length;
  return (
    <section aria-labelledby="t-recibos" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="t-recibos" className="m-0 text-sm font-bold">
          Recibos firmados
        </h2>
        <span className="text-xs text-muted-foreground">Se guardan en el archivo privado del sistema al firmar; el delivery los ve en su app, en Mis pagos.</span>
        <span className="ml-auto flex items-center gap-1.5">
          <Link href={`/despacho-ciudad/control?semana=${p.jueves}&mes=${otro(-1)}`} aria-label="Mes anterior" className={`${botonSec} w-9 px-0`}>
            ‹
          </Link>
          <span className="inline-flex min-h-9 items-center rounded-lg border border-primario bg-primario-suave px-3 text-[13px] font-semibold text-primario first-letter:uppercase">{mesTexto}</span>
          <Link href={`/despacho-ciudad/control?semana=${p.jueves}&mes=${otro(1)}`} aria-label="Mes siguiente" className={`${botonSec} w-9 px-0`}>
            ›
          </Link>
          {firmados > 0 && (
            <a href={`/despacho-ciudad/control/recibos?mes=${p.mes}`} className={botonSec}>
              Descargar todos ({firmados}) en un PDF
            </a>
          )}
        </span>
      </div>
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full min-w-[640px] border-collapse text-[13px]">
          <thead>
            <tr className="bg-muted/50 text-left text-xs text-muted-foreground">
              <th scope="col" className="px-2.5 py-2 font-semibold">
                Semana
              </th>
              <th scope="col" className="px-2.5 py-2 font-semibold">
                Repartidor
              </th>
              <th scope="col" className="px-2.5 py-2 text-right font-semibold">
                {principal ? "Oceans" : "Total"}
              </th>
              <th scope="col" className="px-2.5 py-2 font-semibold">
                Estado
              </th>
              <th scope="col" className="px-2.5 py-2 font-semibold">
                Firmado
              </th>
              <th scope="col" className="px-2.5 py-2 font-semibold">
                PDF
              </th>
            </tr>
          </thead>
          <tbody>
            {p.recibos.length ? (
              p.recibos.map((r) => (
                <tr key={r.id} className="border-t border-border/60">
                  <td className="px-2.5 py-2">
                    {diaCorto(r.semana)} – {diaCorto(sumarDias(r.semana, 6))}
                  </td>
                  <td className="px-2.5 py-2 font-semibold">{r.delivery}</td>
                  <td className="px-2.5 py-2 text-right">{r.total === null ? "—" : plata(r.total)}</td>
                  <td className="px-2.5 py-2">
                    <span className={`${chip} ${ESTADOS[r.estado][1]}`}>{r.estado === "enviada" ? "Enviado, por firmar" : ESTADOS[r.estado][0]}</span>
                  </td>
                  <td className="px-2.5 py-2 text-muted-foreground">{r.firmadaEn ? fechaHora(r.firmadaEn) : "—"}</td>
                  <td className="px-2.5 py-2">
                    {r.estado === "firmada" && r.pdf ? (
                      <a href={`/despacho-ciudad/control/recibo/${r.id}`} target="_blank" rel="noreferrer" className="font-semibold text-primario">
                        Descargar
                      </a>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={6} className="px-2.5 py-3 text-muted-foreground">
                  Todavía no hay semanas mandadas en este mes.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
