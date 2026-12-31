"use client";

// La ficha de un pedido en la Reportería: sus líneas, su recorrido, sus salidas, el cobro, las observaciones y los cambios a mano. «Editar» es del equipo
// de seguimiento; «Acreditar», de quien concilia. Los dos piden motivo y quedan en el registro.

import { useEffect, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { enlaceDeConciliado } from "@/lib/conciliacion/conciliado-con";
import { useRouter, useSearchParams } from "next/navigation";
import { Badge, type Tone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useMomento } from "@/components/ui/fecha-hora";
import { anilloFoco, fieldClass, labelClass } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { Ventana } from "@/components/ui/ventana";
import { usePuedeAbrir } from "@/components/modulos-contexto";
import { NOMBRE_METODO, type Metodo } from "@/lib/conciliacion/cobros-tiendas";
import { MARCAS, ORIGENES, RESPONSABLES, type MarcaPago, type Responsable } from "@/lib/reporteria/cobros";
import { CICLOS, type GrupoCiclo } from "@/lib/reporteria/ciclo";
import type { PermisosRep } from "@/lib/reporteria/contexto";
import { CAMPOS_DE_COSTO, comoTexto, EDITABLES_FICHA, nombreDeCampo } from "@/lib/reporteria/editables";
import { TIPOS_SALIDA } from "@/lib/reporteria/salidas";
import type { PedidoRep } from "@/lib/reporteria/tipos";
import { acreditarPedidoRep, crearObservacionRep, detallePedidoRep, editarPedidoRep, resolverObservacionRep, type DetalleRep } from "./actions";
import { ComprobantesPedido } from "../tienda-pedidos/[id]/comprobantes-pedido";
import { diaCorto, dinero } from "./tabla-rep";

export const TONO_CICLO: Record<GrupoCiclo, Tone> = { cerrado: "success", falta: "warning", en_camino: "azul", revisar: "destructive" };
export const TONO_MARCA: Record<MarcaPago, Tone> = { acreditado: "success", entregado: "warning", anticipado: "azul", reportado: "warning", sin_pago: "neutral" };
export const NOMBRE_ESTADO: Record<string, string> = { entregada: "Entregado", devuelta: "Devuelto", cancelada: "Anulado", no_gestionada: "No gestionado", en_transito: "En camino", pendiente: "Por despachar" };
export const NOMBRE_GRUPO = { entregado: "Entregado", devuelto: "Devuelto", novedad: "Novedad", en_ruta: "En ruta" } as const;

const FALLO = "No se pudo completar. Revisa tu conexión y vuelve a intentarlo.";

function Bloque({ titulo, extra, children }: { titulo: string; extra?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 border-t border-border pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="m-0 text-sm font-semibold">{titulo}</h3>
        {extra}
      </div>
      {children}
    </section>
  );
}

const Dato = ({ nombre, children }: { nombre: string; children: ReactNode }) => (
  <div className="min-w-0">
    <dt className="text-xs text-muted-foreground">{nombre}</dt>
    <dd className="m-0 text-sm break-words">{children || "—"}</dd>
  </div>
);

/** Los pasos del pedido con su fecha; el que no pasó queda sin marcar. */
function Recorrido({ p }: { p: PedidoRep }) {
  const pasos: [string, string | null, boolean][] = [
    ["Creado", p.fecha, true],
    ["Confirmado", p.confirmadaEn, !!p.confirmadaEn],
    ["Despachado", p.despachadaEn ?? p.salidas[0]?.fecha ?? null, !!p.despachadaEn || p.salidas.length > 0],
    p.estado === "devuelta"
      ? ["Devuelto", p.devueltaEn, true]
      : p.estado === "cancelada" || p.estado === "no_gestionada"
        ? ["Anulado", null, true]
        : ["Entregado", p.entregadaEn, p.estado === "entregada"],
    ["Acreditado", p.cobro.marca === "acreditado" ? (p.cobro.deposito?.fecha ?? null) : null, p.cobro.marca === "acreditado"],
    [p.cierreMes ?? "Cierre", null, !!p.cierreMes],
  ];
  return (
    <ol className="m-0 grid list-none grid-cols-3 gap-3 p-0 sm:grid-cols-6">
      {pasos.map(([nombre, fecha, hecho]) => (
        <li key={nombre} className="flex min-w-0 flex-col gap-1 text-xs">
          <span aria-hidden="true" className={`h-1 rounded-full ${hecho ? "bg-success" : "bg-border"}`} />
          <span className={hecho ? "font-medium" : "text-muted-foreground"}>
            {nombre}
            <span className="sr-only">{hecho ? " (hecho)" : " (pendiente)"}</span>
          </span>
          <span className="text-muted-foreground tabular-nums">{fecha ? diaCorto(fecha) : ""}</span>
        </li>
      ))}
    </ol>
  );
}

function Editar({ p, conCostos, alTerminar }: { p: PedidoRep; conCostos: boolean; alTerminar: () => void }) {
  const [columna, setColumna] = useState(EDITABLES_FICHA[0].columna as string);
  const campo = EDITABLES_FICHA.find((e) => e.columna === columna)!;
  const actual = p.manual[campo.columna];
  const [valor, setValor] = useState(String(actual ?? ""));
  const [motivo, setMotivo] = useState("");
  const [guardando, iniciar] = useTransition();
  const { mostrarToast } = useToast();

  function elegir(c: string) {
    setColumna(c);
    const v = p.manual[c as keyof PedidoRep["manual"]];
    setValor(typeof v === "boolean" ? (v ? "si" : "no") : String(v ?? ""));
  }
  const guardar = () =>
    iniciar(async () => {
      const r = await editarPedidoRep(p.id, columna, campo.tipo === "si_no" ? valor === "si" : valor, motivo).catch(() => ({ error: FALLO }));
      if ("error" in r) return mostrarToast(r.error, "destructive");
      mostrarToast(r.pendiente ? "El pedido está cerrado: quedó pedido a Administración." : "Cambio guardado.");
      alTerminar();
    });

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted/40 p-4">
      {p.cierreMes && <p className="m-0 text-sm">Está en {p.cierreMes}: el cambio lo autoriza Administración.</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1">
          <span className={labelClass}>Dato</span>
          <select className={fieldClass} value={columna} onChange={(e) => elegir(e.target.value)}>
            {EDITABLES_FICHA.filter((e) => conCostos || !CAMPOS_DE_COSTO.has(e.columna)).map((e) => (
              <option key={e.columna} value={e.columna}>
                {e.etiqueta}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className={labelClass}>Valor (hoy: {comoTexto(actual) ?? "vacío"})</span>
          {campo.tipo === "si_no" ? (
            <select className={fieldClass} value={valor} onChange={(e) => setValor(e.target.value)}>
              <option value="no">No</option>
              <option value="si">Sí</option>
            </select>
          ) : (
            <>
              <input className={fieldClass} value={valor} inputMode={campo.tipo === "monto" ? "decimal" : undefined} list={campo.opciones ? `op-${columna}` : undefined} maxLength={campo.max ?? 120} onChange={(e) => setValor(e.target.value)} />
              {campo.opciones && (
                <datalist id={`op-${columna}`}>
                  {campo.opciones.map((o) => (
                    <option key={o} value={o} />
                  ))}
                </datalist>
              )}
            </>
          )}
        </label>
      </div>
      <label className="flex flex-col gap-1">
        <span className={labelClass}>Motivo del cambio *</span>
        <textarea className={fieldClass} rows={2} value={motivo} maxLength={500} onChange={(e) => setMotivo(e.target.value)} />
      </label>
      <div>
        <Button type="button" disabled={guardando || motivo.trim().length < 3} onClick={guardar}>
          {guardando ? "Guardando…" : p.cierreMes ? "Pedir autorización" : "Guardar cambio"}
        </Button>
      </div>
    </div>
  );
}

function Acreditar({ p, alTerminar }: { p: PedidoRep; alTerminar: () => void }) {
  const d = p.cobro.deposito;
  const ya = p.cobro.marca === "acreditado" && !!d;
  const [fecha, setFecha] = useState(d?.fecha ?? "");
  const [banco, setBanco] = useState(d?.banco ?? "");
  const [referencia, setReferencia] = useState(d?.referencia ?? "");
  const [motivo, setMotivo] = useState("");
  const [guardando, iniciar] = useTransition();
  const { mostrarToast } = useToast();
  const guardar = () =>
    iniciar(async () => {
      const r = await acreditarPedidoRep(p.id, { fecha, banco, referencia, motivo }).catch(() => ({ error: FALLO }));
      if ("error" in r) return mostrarToast(r.error, "destructive");
      mostrarToast(r.aviso ?? "Pago acreditado.");
      alTerminar();
    });
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted/40 p-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1">
          <span className={labelClass}>Fecha del depósito *</span>
          <input type="date" className={fieldClass} value={fecha} onChange={(e) => setFecha(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1">
          <span className={labelClass}>Banco *</span>
          <input className={fieldClass} value={banco} maxLength={80} placeholder="Ej: Banco General" onChange={(e) => setBanco(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1">
          <span className={labelClass}>Referencia *</span>
          <input className={fieldClass} value={referencia} maxLength={80} placeholder="Ej: 1495163" onChange={(e) => setReferencia(e.target.value)} />
        </label>
      </div>
      {ya && (
        <label className="flex flex-col gap-1">
          <span className={labelClass}>Motivo del cambio</span>
          <input className={fieldClass} value={motivo} maxLength={500} onChange={(e) => setMotivo(e.target.value)} />
        </label>
      )}
      <div>
        <Button type="button" disabled={guardando || !fecha || !banco.trim() || !referencia.trim()} onClick={guardar}>
          {guardando ? "Acreditando…" : ya ? "Guardar datos" : "Acreditar y marcar Pagado en Shopify"}
        </Button>
      </div>
    </div>
  );
}

function NuevaObservacion({ p, soloDeposito, alTerminar }: { p: PedidoRep; soloDeposito: boolean; alTerminar: () => void }) {
  const [sobre, setSobre] = useState(soloDeposito ? "deposito" : "pedido");
  const [responsable, setResponsable] = useState<Responsable | "">("");
  const [texto, setTexto] = useState("");
  const [guardando, iniciar] = useTransition();
  const { mostrarToast } = useToast();
  const guardar = () =>
    iniciar(async () => {
      const r = await crearObservacionRep(p.id, sobre, responsable, texto).catch(() => ({ error: FALLO }));
      if (r.error) return mostrarToast(r.error, "destructive");
      mostrarToast(responsable === "atc" || responsable === "despacho" ? `${RESPONSABLES[responsable]} lo ve en su sección.` : "Observación guardada.");
      setTexto("");
      alTerminar();
    });
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {!soloDeposito && (
          <label className="flex flex-col gap-1">
            <span className={labelClass}>Sobre</span>
            <select className={fieldClass} value={sobre} onChange={(e) => setSobre(e.target.value)}>
              <option value="pedido">El pedido</option>
              <option value="deposito">Su depósito</option>
            </select>
          </label>
        )}
        <label className="flex flex-col gap-1">
          <span className={labelClass}>Responsable</span>
          <select className={fieldClass} value={responsable} onChange={(e) => setResponsable(e.target.value as Responsable | "")}>
            <option value="">Elegir…</option>
            {Object.entries(RESPONSABLES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="flex flex-col gap-1">
        <span className={labelClass}>Observación</span>
        <textarea className={fieldClass} rows={2} value={texto} maxLength={1000} placeholder="Ej: ¿El cliente recibió las dos unidades?" onChange={(e) => setTexto(e.target.value)} />
      </label>
      <div>
        <Button type="button" variant="secondary" disabled={guardando || !responsable || texto.trim().length < 3} onClick={guardar}>
          {guardando ? "Guardando…" : "Agregar observación"}
        </Button>
      </div>
    </div>
  );
}

export function FichaPedidoRep({ pedido: p, permisos, conCostos, alCerrar }: { pedido: PedidoRep | null; permisos: PermisosRep; conCostos: boolean; alCerrar: () => void }) {
  return (
    <Ventana
      abierto={!!p}
      alCerrar={alCerrar}
      lado="derecha"
      ancho="lg"
      titulo={
        p ? (
          <span className="flex flex-wrap items-center gap-2">
            Pedido {p.numero}
            <Badge tone={TONO_CICLO[p.ciclo.grupo]}>{CICLOS[p.ciclo.grupo]}</Badge>
            {p.sinRetiro && <Badge tone="warning">Reembolsado sin retiro</Badge>}
          </span>
        ) : (
          "Pedido"
        )
      }
    >
      {p && <Contenido key={p.id} p={p} permisos={permisos} conCostos={conCostos} />}
    </Ventana>
  );
}

function Contenido({ p, permisos, conCostos }: { p: PedidoRep; permisos: PermisosRep; conCostos: boolean }) {
  const router = useRouter();
  const momento = useMomento();
  const { mostrarToast } = useToast();
  const [panel, setPanel] = useState<"editar" | "acreditar" | null>(null);
  const [vuelta, setVuelta] = useState(0);
  const [detalle, setDetalle] = useState<DetalleRep | { error: string } | null>(null);
  const [, iniciar] = useTransition();

  useEffect(() => {
    let vigente = true;
    detallePedidoRep(p.id)
      .catch(() => ({ error: FALLO }))
      .then((r) => vigente && setDetalle(r));
    return () => {
      vigente = false;
    };
  }, [p.id, vuelta]);

  function releer() {
    setPanel(null);
    setVuelta((n) => n + 1);
    router.refresh();
  }
  const resolver = (id: string) =>
    iniciar(async () => {
      const r = await resolverObservacionRep(id).catch(() => ({ error: FALLO }));
      if (r.error) mostrarToast(r.error, "destructive");
      else releer();
    });

  const obs = detalle && !("error" in detalle) ? detalle.observaciones : [];
  const cambios = detalle && !("error" in detalle) ? detalle.cambios : [];
  const conciliado = detalle && !("error" in detalle) ? detalle.conciliado : null;
  const veCobros = usePuedeAbrir("cobros-tiendas");
  const seAcredita = permisos.acreditar && !p.cierreMes && (p.estado === "entregada" || !!p.anticipadoPor);
  return (
    <div className="flex flex-col gap-5 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="m-0 text-sm">{p.ciclo.paso}{p.sinRetiro && " · Se reembolsó y el cliente se queda el producto: no se espera una devolución."}</p>
        <div className="flex flex-wrap gap-2">
          {permisos.editar && (
            <Button type="button" variant="secondary" aria-expanded={panel === "editar"} onClick={() => setPanel(panel === "editar" ? null : "editar")}>
              Editar
            </Button>
          )}
          {seAcredita && (
            <Button type="button" variant="secondary" aria-expanded={panel === "acreditar"} onClick={() => setPanel(panel === "acreditar" ? null : "acreditar")}>
              {p.cobro.marca === "acreditado" ? "Datos del depósito" : "Acreditar"}
            </Button>
          )}
        </div>
      </div>
      {panel === "editar" && <Editar p={p} conCostos={conCostos} alTerminar={releer} />}
      {panel === "acreditar" && <Acreditar p={p} alTerminar={releer} />}
      <Recorrido p={p} />

      <Bloque titulo="Cliente">
        <dl className="m-0 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Dato nombre="Nombre">{p.cliente}</Dato>
          <Dato nombre="Teléfono">{p.telefono}</Dato>
          <Dato nombre="Zona">{[p.zona, p.provincia].filter(Boolean).join(" · ")}</Dato>
          <div className="col-span-2 sm:col-span-3">
            <Dato nombre="Dirección">{[p.corregimiento, p.direccion].filter(Boolean).join(", ")}</Dato>
          </div>
        </dl>
      </Bloque>

      <Bloque titulo="Líneas">
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {p.lineas.map((l, i) => (
            <li key={i} className="flex items-start justify-between gap-3 text-sm">
              <span className="min-w-0">
                {l.nombreSistema ?? l.producto}
                {l.servicio && <span className="text-muted-foreground"> · cargo</span>}
                <span className="block text-xs text-muted-foreground">{l.codigo ?? (l.servicio ? "" : `Sin vincular${l.sku ? `: ${l.sku}` : ""}`)}</span>
              </span>
              <span className="shrink-0 text-right tabular-nums">
                {l.vigente !== l.pedida ? (
                  <>
                    {l.vigente} <span className="text-muted-foreground">(pidió {l.pedida})</span>
                  </>
                ) : (
                  l.vigente
                )}
                {conCostos && !l.servicio && <span className="block text-xs text-muted-foreground">{l.costoUnitario === null ? "sin costo" : `${dinero(l.costoUnitario)} c/u`}</span>}
              </span>
            </li>
          ))}
        </ul>
        <p className="m-0 flex justify-between text-sm font-semibold">
          <span>Total</span>
          <span className="tabular-nums">{dinero(p.total)}</span>
        </p>
        {p.precioChat && (
          <p className="m-0 text-xs text-muted-foreground">
            Precio aprobado por atención al cliente: era {dinero(p.precioChat.original)}, se cobró {dinero(p.precioChat.aprobado)} (−{dinero(p.precioChat.diferencia)}){p.precioChat.motivo ? ` · ${p.precioChat.motivo}` : ""}.
          </p>
        )}
      </Bloque>

      <Bloque titulo="Salidas" extra={<span className="text-xs text-muted-foreground">{p.costoEnvios !== null && conCostos ? `Envíos ${dinero(p.costoEnvios)}` : ""}</span>}>
        {p.salidas.length ? (
          <ul className="m-0 flex list-none flex-col gap-2 p-0 text-sm">
            {p.salidas.map((s) => (
              <li key={s.clave} className="flex items-start justify-between gap-3">
                <span className="min-w-0">
                  <b className="font-medium">{TIPOS_SALIDA[s.tipo]}</b> · {s.courier ?? "Sin courier"} · {diaCorto(s.fecha)}
                  <span className="block text-xs text-muted-foreground">{[s.guia && `Guía ${s.guia}`, s.estado, s.causa].filter(Boolean).join(" · ")}</span>
                </span>
                {conCostos && <span className="shrink-0 tabular-nums">{dinero(s.costo)}</span>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 text-sm text-muted-foreground">No ha salido.</p>
        )}
        {p.cobrosDeMas > 0 && (
          <p className="m-0 flex items-center gap-2 text-sm text-destructive">
            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-destructive" />
            Servientrega cobró {p.cobrosDeMas === 1 ? "una vez" : `${p.cobrosDeMas} veces`} más de las que salió.
          </p>
        )}
      </Bloque>

      <Bloque titulo="Cobro" extra={<Badge tone={TONO_MARCA[p.cobro.marca]}>{MARCAS[p.cobro.marca]}</Badge>}>
        <dl className="m-0 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Dato nombre="De dónde viene">{ORIGENES[p.cobro.origen]}</Dato>
          <Dato nombre="Depósito">{p.cobro.deposito && [diaCorto(p.cobro.deposito.fecha), p.cobro.deposito.banco, p.cobro.deposito.referencia && `ref. ${p.cobro.deposito.referencia}`].filter(Boolean).join(" · ")}</Dato>
          <Dato nombre="Lo tiene">{p.cobro.responsable && RESPONSABLES[p.cobro.responsable]}</Dato>
        </dl>
        {conciliado && (
          <p className="m-0 text-sm">
            <span className="text-muted-foreground">Conciliado con </span>
            {[conciliado.metodo && NOMBRE_METODO[conciliado.metodo as Metodo], conciliado.banco, diaCorto(conciliado.fecha), conciliado.a].filter(Boolean).join(" · ")}
            {veCobros && (
              <Link href={enlaceDeConciliado(conciliado)} className={`ml-2 rounded font-medium text-primario underline-offset-2 hover:underline ${anilloFoco}`}>
                Ver la entrada del banco
              </Link>
            )}
          </p>
        )}
        {p.cobro.traba && <p className="m-0 text-sm">{p.cobro.traba}</p>}
        {/* El comprobante que subió la asesora, para buscarlo en el banco sin salir de aquí (26 dic 2026). */}
        {p.anticipadoPor && (
          <div className="flex flex-col gap-2">
            <p className="m-0 text-xs text-muted-foreground">Comprobante del pago por adelantado · lo marcó {p.anticipadoPor}</p>
            <ComprobantesPedido key={p.id} ordenId={p.id} />
          </div>
        )}
      </Bloque>

      {p.casos.length > 0 && (
        <Bloque titulo="Cambios y reembolsos">
          <ul className="m-0 flex list-none flex-col gap-2 p-0 text-sm">
            {p.casos.map((c) => (
              <li key={c.id}>
                <b className="font-medium capitalize">{c.tipos.join(", ") || "Caso"}</b> · {c.estado ?? "Sin estado"}
                <span className="block text-xs text-muted-foreground">{[c.reembolso && `Reembolso ${dinero(c.reembolso)}`, c.detalle].filter(Boolean).join(" · ")}</span>
              </li>
            ))}
          </ul>
        </Bloque>
      )}

      <Bloque titulo="Observaciones">
        {!detalle ? (
          <p role="status" className="m-0 text-sm text-muted-foreground">
            Cargando…
          </p>
        ) : "error" in detalle ? (
          <p role="alert" className="m-0 text-sm text-destructive">
            {detalle.error}
          </p>
        ) : (
          obs.map((o) => (
            <div key={o.id} className="flex flex-col gap-1 rounded-lg border border-border p-3 text-sm">
              <span className="flex flex-wrap items-center gap-2">
                <Badge tone={o.resueltaEn ? "neutral" : "warning"}>{o.resueltaEn ? "Resuelta" : RESPONSABLES[o.responsable as Responsable]}</Badge>
                {o.sobre === "deposito" && <span className="text-xs text-muted-foreground">Depósito</span>}
                <span className="text-xs text-muted-foreground">
                  {o.creadoPor} · {momento(o.creadoEn)}
                </span>
              </span>
              <p className="m-0 whitespace-pre-wrap">{o.texto}</p>
              {o.respuesta && (
                <p className="m-0 rounded-md bg-muted px-3 py-2">
                  {o.respuesta}
                  <span className="block text-xs text-muted-foreground">
                    {o.respondidaPor} · {momento(o.respondidaEn)}
                  </span>
                </p>
              )}
              {!o.resueltaEn && (permisos.editar || (permisos.acreditar && o.sobre === "deposito")) && (
                <button type="button" onClick={() => resolver(o.id)} className={`min-h-9 self-start rounded-md border border-border-control bg-card px-3 text-[13px] font-medium hover:bg-muted ${anilloFoco}`}>
                  Resolver
                </button>
              )}
            </div>
          ))
        )}
        {(permisos.editar || permisos.acreditar) && <NuevaObservacion p={p} soloDeposito={!permisos.editar} alTerminar={releer} />}
      </Bloque>

      <Bloque titulo="Cambios a mano">
        {cambios.length ? (
          <ul className="m-0 flex list-none flex-col gap-2 p-0 text-sm">
            {cambios.map((c) => (
              <li key={c.id}>
                <b className="font-medium">{nombreDeCampo(c.campo)}</b>: {c.antes ?? "vacío"} → {c.despues ?? "vacío"}
                <span className="block text-xs text-muted-foreground">
                  {[c.motivo, `${c.quien ?? "—"} · ${momento(c.cuando)}`, c.autorizo && `autorizó ${c.autorizo}`].filter(Boolean).join(" · ")}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 text-sm text-muted-foreground">Sin cambios a mano.</p>
        )}
      </Bloque>
    </div>
  );
}

/** Abre la ficha de un pedido de la lista; al refrescarse la página, la ficha muestra lo nuevo. */
export function useFichaRep(pedidos: readonly PedidoRep[], permisos: PermisosRep, conCostos: boolean) {
  // Un enlace de otra pantalla (Cobros de tiendas) trae el pedido en la dirección.
  const deLaDireccion = useSearchParams().get("pedido");
  const [id, setId] = useState<string | null>(deLaDireccion);
  return { abrir: setId, ficha: <FichaPedidoRep pedido={pedidos.find((p) => p.id === id) ?? null} permisos={permisos} conCostos={conCostos} alCerrar={() => setId(null)} /> };
}
