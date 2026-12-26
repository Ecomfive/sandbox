"use client";

import { useState, type ReactNode } from "react";
import type { IconoComp } from "@/components/tabla/botones-vista";
import { Ventana } from "@/components/ui/ventana";
import { TablaDatos, type ColumnaTabla } from "@/components/tabla/tabla-datos";
import { claseCifra } from "@/components/af4/estilos-af4";
import { Campo } from "@/components/ui/campo-ficha";
import { anilloFoco, fieldClass } from "@/components/ui/field";
import { FichaCrear, type AyudaFaltantes } from "@/components/ui/ficha-crear";
import { Seccion } from "@/components/ui/seccion-ficha";
import { dinero2, SIN_DATO } from "@/lib/af4/formato";
import { fechaCorta } from "@/lib/af4/fecha";
import { CalendarioIcon, GastoIcon, PedidoIcon, PersonaIcon } from "@/lib/nav-icons";
import { CLASES_PARTE, TIPOS_MOVIMIENTO_GRUPO, etiquetaTipoGrupo, type TipoMovGrupo } from "@/lib/finanzas/prestamos-grupo";
import type { DefTabla } from "@/lib/tabla/motor";
import type { NombreFilas } from "@/lib/tabla/pie";
import { ConfirmarEnFila } from "../confirmar-en-fila";
import { crearMovimientoGrupo, crearParteGrupo, editarMovimientoGrupo, eliminarMovimientoGrupo } from "../grupo-actions";
import { CampoComprobantes, guardarConComprobantes, ListaComprobantes, SIN_CAMBIOS, VerComprobante, type CambiosComprobantes } from "./comprobantes-campo";

type Opcion = { id: string; nombre: string };

/** Un comprobante para abrir: subido en el movimiento, o el del pago de Financiamientos del que nació. */
export type ComprobanteFila = { de: "movimiento"; id: string; ruta: string; nombre: string } | { de: "pago"; id: string; codigo: string; nombre: string };

export interface FilaMovGrupo {
  id: string;
  fecha: string;
  vence: string | null;
  tipo: TipoMovGrupo;
  acreedor: string;
  deudor: string;
  /** Positivo sube la deuda; negativo, abono. */
  monto: number;
  concepto: string;
  ordenes: string;
  medio: string;
  origen: "manual" | "clickup" | "libro" | "sistema" | "excel";
  naturaleza: "deuda" | "aporte";
  segmento: string;
  paisFinanciado: string;
  paisPaga: string;
  soporte: string;
  nota: string;
  acreedorId: string;
  deudorId: string;
  /** Falso: nació en otra parte (un pago, el libro, ClickUp…) y aquí solo se cambian su soporte y sus comprobantes. */
  editaEntero: boolean;
  comprobantes: ComprobanteFila[];
  /** Solo en los préstamos (mejora 70). */
  historial: HistorialFila | null;
}

export interface HistorialFila {
  costos: { fecha: string; concepto: string; monto: number; comprobantes: ComprobanteFila[] }[];
  abonos: { fecha: string; monto: number; comprobantes: ComprobanteFila[] }[];
  pagado: number;
  pendiente: number;
  costoTotal: number;
  costoPct: number | null;
}

const ORIGEN: Record<FilaMovGrupo["origen"], string> = { manual: "A mano", clickup: "ClickUp", libro: "Del libro", sistema: "Del portal (interés, neteo o pago de otro país)", excel: "Estado de cuenta (Excel)" };

/** Los comprobantes de la comisión y de lo que se devolvió de un préstamo. */
const delRetorno = (r: FilaMovGrupo) => (r.historial ? [...r.historial.costos, ...r.historial.abonos].reduce((a, x) => a + x.comprobantes.length, 0) : 0);

const DEF: DefTabla<FilaMovGrupo> = {
  clave: "tesoreria-grupo-movimientos",
  campos: [
    { id: "concepto", etiqueta: "Concepto", tipo: "texto", valor: (r) => `${r.concepto} ${r.ordenes}` },
    { id: "deudor", etiqueta: "Debe", tipo: "seleccion", valores: (r) => [r.deudor], agrupable: true },
    { id: "acreedor", etiqueta: "Le debe a", tipo: "seleccion", valores: (r) => [r.acreedor], agrupable: true },
    { id: "tipo", etiqueta: "Tipo", tipo: "seleccion", valores: (r) => [etiquetaTipoGrupo(r.tipo)], agrupable: true },
    { id: "segmento", etiqueta: "Segmento", tipo: "seleccion", valores: (r) => [r.segmento], agrupable: true },
    { id: "paisFinanciado", etiqueta: "País del financiamiento", tipo: "seleccion", valores: (r) => (r.paisFinanciado ? [r.paisFinanciado] : []), agrupable: true },
    { id: "paisPaga", etiqueta: "País que paga", tipo: "seleccion", valores: (r) => (r.paisPaga ? [r.paisPaga] : []), agrupable: true },
    { id: "origen", etiqueta: "Origen", tipo: "seleccion", valores: (r) => [ORIGEN[r.origen]] },
    { id: "naturaleza", etiqueta: "Naturaleza", tipo: "seleccion", valores: (r) => [r.naturaleza === "aporte" ? "Aporte de capital" : "Deuda"] },
    { id: "comprobante", etiqueta: "Comprobante", tipo: "seleccion", valores: (r) => [r.comprobantes.length ? "Con comprobante" : "Sin comprobante"], agrupable: true },
  ],
};
const NOMBRE: NombreFilas = { singular: "movimiento", plural: "movimientos" };
const ICONOS: Record<string, IconoComp> = { naturaleza: GastoIcon, concepto: GastoIcon, deudor: PersonaIcon, acreedor: PersonaIcon, tipo: PedidoIcon, origen: CalendarioIcon, segmento: PedidoIcon, paisFinanciado: PersonaIcon, paisPaga: PersonaIcon, comprobante: PedidoIcon };

/** Lo que la columna «Comprobante» necesita de la tabla: abrir el detalle del movimiento. */
type ContextoMov = { verDetalle: (id: string) => void };

/** «Ver comprobante»: con uno lo abre; con varios, o con los de la comisión y el retorno, lleva al detalle. */
function CeldaComprobante({ r, verDetalle }: { r: FilaMovGrupo } & ContextoMov) {
  const retorno = delRetorno(r);
  if (!r.comprobantes.length && !retorno) return SIN_DATO;
  const enlace = `whitespace-nowrap rounded text-left text-xs font-medium text-primario underline underline-offset-2 ${anilloFoco}`;
  return (
    <span className="flex flex-col items-start gap-0.5">
      {r.comprobantes.length === 1 && <VerComprobante c={r.comprobantes[0]} etiqueta="Ver comprobante" />}
      {r.comprobantes.length > 1 && (
        <button type="button" onClick={() => verDetalle(r.id)} aria-label={`Ver los ${r.comprobantes.length} comprobantes de «${r.concepto}»`} className={enlace}>
          Ver {r.comprobantes.length} comprobantes
        </button>
      )}
      {retorno > 0 && (
        <button type="button" onClick={() => verDetalle(r.id)} aria-label={`Ver los comprobantes de la comisión y el retorno de «${r.concepto}»`} className={enlace}>
          Comisión y retorno ({retorno})
        </button>
      )}
    </span>
  );
}

const COLUMNAS: ColumnaTabla<FilaMovGrupo, ContextoMov>[] = [
  { id: "fecha", label: "Fecha", ocultable: false, render: (r) => fechaCorta(r.fecha) },
  { id: "deudor", label: "Debe", ocultable: false, render: (r) => r.deudor },
  { id: "acreedor", label: "Le debe a", ocultable: false, render: (r) => r.acreedor },
  { id: "tipo", label: "Tipo", ocultable: true, render: (r) => (r.naturaleza === "aporte" ? "Aporte de capital" : etiquetaTipoGrupo(r.tipo)) },
  { id: "monto", label: "Monto", ocultable: false, clase: `text-right ${claseCifra}`, render: (r) => dinero2(r.monto) },
  { id: "vence", label: "Vence", ocultable: true, render: (r) => (r.vence ? fechaCorta(r.vence) : SIN_DATO) },
  { id: "concepto", label: "Concepto", ocultable: true, render: (r) => r.concepto },
  { id: "ordenes", label: "Órdenes", ocultable: true, render: (r) => r.ordenes || SIN_DATO },
  { id: "segmento", label: "Segmento", ocultable: true, render: (r) => r.segmento },
  { id: "paisFinanciado", label: "País del financiamiento", ocultable: true, oculta: true, render: (r) => r.paisFinanciado || SIN_DATO },
  { id: "paisPaga", label: "País que paga", ocultable: true, oculta: true, render: (r) => r.paisPaga || SIN_DATO },
  { id: "medio", label: "Medio", ocultable: true, oculta: true, render: (r) => r.medio || SIN_DATO },
  { id: "soporte", label: "Soporte", ocultable: true, oculta: true, render: (r) => r.soporte || SIN_DATO },
  { id: "comprobante", label: "Comprobante", ocultable: true, render: (r, c) => <CeldaComprobante r={r} verDetalle={c.verDetalle} /> },
];

function Lista({ id, name, opciones, vacio, invalido, inicial }: { id: string; name: string; opciones: Opcion[]; vacio: string; invalido?: boolean; inicial?: string }) {
  return (
    <select id={id} name={name} required defaultValue={inicial ?? ""} aria-invalid={invalido || undefined} className={`${fieldClass} w-full`}>
      <option value="" disabled>
        {vacio}
      </option>
      {opciones.map((o) => (
        <option key={o.id} value={o.id}>
          {o.nombre}
        </option>
      ))}
    </select>
  );
}

function CampoSoporte({ id, inicial }: { id: string; inicial?: string }) {
  return (
    <Campo etiqueta="Soporte" id={id}>
      <input id={id} name="soporte" maxLength={300} defaultValue={inicial} placeholder="Ej: Acta de socios del 3 nov, transferencia BG 4471" className={`${fieldClass} w-full`} />
    </Campo>
  );
}

/** Los datos de un movimiento: vacíos al crear, con lo suyo (`m`) al editar. */
function CamposMovimiento({
  m,
  partes,
  hoy,
  prefijo,
  faltante,
  invalido,
  soporteYComprobantes,
}: {
  m?: FilaMovGrupo;
  partes: Opcion[];
  hoy: string;
  prefijo: string;
  soporteYComprobantes: ReactNode;
} & AyudaFaltantes) {
  const k = (campo: string) => `${prefijo}-${campo}`;
  // Una parte que ya no está activa sigue saliendo en el movimiento que la tiene.
  const conActual = (id?: string, nombre?: string) => (id && !partes.some((p) => p.id === id) ? [...partes, { id, nombre: nombre ?? "—" }] : partes);
  return (
    <>
      <Seccion icono={PersonaIcon} titulo="Quién">
        <Campo etiqueta="Debe (quien recibió la plata)" id={k("deudor")} obligatorio faltante={faltante}>
          <Lista id={k("deudor")} name="deudor_id" inicial={m?.deudorId} opciones={conActual(m?.deudorId, m?.deudor)} vacio="Elegir" invalido={invalido(k("deudor"))} />
        </Campo>
        <Campo etiqueta="Le debe a (quien prestó o pagó)" id={k("acreedor")} obligatorio faltante={faltante}>
          <Lista id={k("acreedor")} name="acreedor_id" inicial={m?.acreedorId} opciones={conActual(m?.acreedorId, m?.acreedor)} vacio="Elegir" invalido={invalido(k("acreedor"))} />
        </Campo>
      </Seccion>
      <Seccion icono={GastoIcon} titulo="Movimiento">
        <Campo etiqueta="Tipo" id={k("tipo")} obligatorio faltante={faltante}>
          <select id={k("tipo")} name="tipo" required defaultValue={m?.tipo ?? "prestamo"} className={`${fieldClass} w-full`}>
            {TIPOS_MOVIMIENTO_GRUPO.map((t) => (
              <option key={t.clave} value={t.clave}>
                {t.etiqueta}
              </option>
            ))}
          </select>
        </Campo>
        <Campo etiqueta="Monto (USD)" id={k("monto")} obligatorio faltante={faltante} mensaje="Debe ser mayor a cero">
          <input id={k("monto")} name="monto" type="number" inputMode="decimal" step="0.01" min="0.01" required defaultValue={m ? Math.abs(m.monto) : undefined} aria-invalid={invalido(k("monto"))} placeholder="Ej: 2500.00" className={`${fieldClass} w-full tabular-nums`} />
        </Campo>
        <Campo etiqueta="Concepto" id={k("concepto")} obligatorio faltante={faltante}>
          <input id={k("concepto")} name="concepto" required maxLength={300} defaultValue={m?.concepto} data-enfocar aria-invalid={invalido(k("concepto"))} placeholder="Ej: Pago de órdenes con la tarjeta" className={`${fieldClass} w-full`} />
        </Campo>
        <Campo etiqueta="Órdenes de compra" id={k("ordenes")}>
          <input id={k("ordenes")} name="ordenes" defaultValue={m?.ordenes} placeholder="Ej: ECOM03-0016, ECOM03-0017" className={`${fieldClass} w-full`} />
        </Campo>
        <Campo etiqueta="Naturaleza (préstamo de un socio)" id={k("naturaleza")}>
          <select id={k("naturaleza")} name="naturaleza" defaultValue={m?.naturaleza ?? "deuda"} className={`${fieldClass} w-full`}>
            <option value="deuda">Deuda: se devuelve</option>
            <option value="aporte">Aporte de capital: no se devuelve</option>
          </select>
        </Campo>
        {soporteYComprobantes}
        <Campo etiqueta="Medio" id={k("medio")}>
          <input id={k("medio")} name="medio" maxLength={60} defaultValue={m?.medio} placeholder="Ej: Tarjeta de un socio, Payoneer" className={`${fieldClass} w-full`} />
        </Campo>
      </Seccion>
      <Seccion icono={CalendarioIcon} titulo="Fechas">
        <Campo etiqueta="Fecha" id={k("fecha")} obligatorio faltante={faltante}>
          <input id={k("fecha")} name="fecha" type="date" required defaultValue={m?.fecha ?? hoy} aria-invalid={invalido(k("fecha"))} className={`${fieldClass} w-full`} />
        </Campo>
        <Campo etiqueta="Vence (vacío = sin fecha)" id={k("vence")}>
          <input id={k("vence")} name="vence" type="date" defaultValue={m?.vence ?? undefined} className={`${fieldClass} w-full`} />
        </Campo>
        <Campo etiqueta="Nota" id={k("nota")}>
          <textarea id={k("nota")} name="nota" rows={2} maxLength={1000} defaultValue={m?.nota} className={`${fieldClass} w-full`} />
        </Campo>
      </Seccion>
    </>
  );
}

function CrearMovimientoPanel({ partes, hoy, conComprobantes }: { partes: Opcion[]; hoy: string; conComprobantes: boolean }) {
  const [cambios, setCambios] = useState<CambiosComprobantes>(SIN_CAMBIOS);
  return (
    <FichaCrear titulo="Nuevo movimiento" etiquetaCrear="Guardar movimiento" action={guardarConComprobantes(crearMovimientoGrupo, cambios)} mensajeExito="Movimiento guardado" alAbrir={() => setCambios(SIN_CAMBIOS)}>
      {(ayuda) => (
        <CamposMovimiento
          partes={partes}
          hoy={hoy}
          prefijo="grupo"
          {...ayuda}
          soporteYComprobantes={
            <>
              <CampoSoporte id="grupo-soporte" />
              <CampoComprobantes id="grupo-comprobante" actuales={[]} cambios={cambios} alCambiar={setCambios} disponible={conComprobantes} />
            </>
          }
        />
      )}
    </FichaCrear>
  );
}

const DONDE_SE_CAMBIA: Partial<Record<FilaMovGrupo["origen"], string>> = {
  libro: "Viene del libro: el monto, la fecha y quién pagó se cambian en la ficha del gasto («Quién lo pagó»).",
  clickup: "Se importó de ClickUp: el monto se corrige con otro movimiento (un abono o un costo).",
};

/** Corregir un movimiento. Lo que nació en otra parte solo cambia su soporte y sus comprobantes. */
function EditarMovimiento({ m, partes, hoy, conComprobantes, alCerrar }: { m: FilaMovGrupo; partes: Opcion[]; hoy: string; conComprobantes: boolean; alCerrar: () => void }) {
  const [cambios, setCambios] = useState<CambiosComprobantes>(SIN_CAMBIOS);
  const [enviando, setEnviando] = useState(false);
  const archivos = (
    <>
      <CampoSoporte id="editar-soporte" inicial={m.soporte} />
      <CampoComprobantes id="editar-comprobante" actuales={m.comprobantes} cambios={cambios} alCambiar={setCambios} disponible={conComprobantes} />
    </>
  );
  return (
    <Ventana abierto alCerrar={() => !enviando && alCerrar()} lado="derecha" ancho="lg" titulo={<span className="text-lg font-semibold">Editar movimiento</span>}>
      <FichaCrear
        incrustada
        titulo="Editar movimiento"
        etiquetaCrear="Guardar cambios"
        action={guardarConComprobantes(editarMovimientoGrupo, cambios)}
        mensajeExito="Movimiento actualizado"
        ocultos={{ id: m.id }}
        alCambiarEnviando={setEnviando}
        alGuardar={alCerrar}
      >
        {(ayuda) =>
          m.editaEntero ? (
            <CamposMovimiento m={m} partes={partes} hoy={hoy} prefijo="editar" {...ayuda} soporteYComprobantes={archivos} />
          ) : (
            <Seccion icono={GastoIcon} titulo={m.concepto}>
              <p className="text-xs text-muted-foreground">{DONDE_SE_CAMBIA[m.origen] ?? "Lo creó el sistema (un pago de Financiamientos, un neteo o un interés): el monto y la fecha se cambian ahí."} Aquí puedes cambiar el soporte y los comprobantes.</p>
              {archivos}
            </Seccion>
          )
        }
      </FichaCrear>
    </Ventana>
  );
}

export function CrearParteGrupo() {
  return (
    <FichaCrear titulo="Nueva parte" etiquetaBoton="Agregar parte" etiquetaCrear="Agregar parte" action={crearParteGrupo} mensajeExito="Parte agregada">
      {({ faltante, invalido }) => (
        <Seccion icono={PersonaIcon} titulo="Parte">
          <Campo etiqueta="Nombre" id="parte-nombre" obligatorio faltante={faltante}>
            <input id="parte-nombre" name="nombre" required maxLength={80} data-enfocar aria-invalid={invalido("parte-nombre")} placeholder="Ej: Ecomfive Honduras" className={`${fieldClass} w-full`} />
          </Campo>
          <Campo etiqueta="Qué es" id="parte-clase" obligatorio faltante={faltante}>
            <select id="parte-clase" name="clase" required defaultValue="empresa" className={`${fieldClass} w-full`}>
              {CLASES_PARTE.map((c) => (
                <option key={c.clave} value={c.clave}>
                  {c.etiqueta}
                </option>
              ))}
            </select>
          </Campo>
        </Seccion>
      )}
    </FichaCrear>
  );
}

function Eliminar({ fila }: { fila: FilaMovGrupo }) {
  if (fila.origen !== "manual" && fila.origen !== "sistema" && fila.origen !== "excel") return null;
  return (
    <ConfirmarEnFila
      etiqueta="Eliminar"
      ariaLabel={`Eliminar el movimiento «${fila.concepto}»`}
      hecho="Movimiento eliminado"
      ejecutar={() => eliminarMovimientoGrupo(fila.id)}
    />
  );
}

function Dato({ etiqueta, ancho, children }: { etiqueta: string; ancho?: boolean; children: ReactNode }) {
  return (
    <div className={ancho ? "col-span-2" : undefined}>
      <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** Una línea del historial (un costo o un abono) con sus comprobantes debajo. */
function LineaHistorial({ texto, monto, comprobantes }: { texto: string; monto: number; comprobantes: ComprobanteFila[] }) {
  return (
    <li className="flex flex-col gap-1 px-3 py-1.5">
      <span className="flex justify-between gap-3">
        <span className="min-w-0 truncate">{texto}</span>
        <span className={claseCifra}>{dinero2(monto)}</span>
      </span>
      {comprobantes.length > 0 ? <ListaComprobantes lista={comprobantes} /> : <span className="text-xs text-muted-foreground">Sin comprobante</span>}
    </li>
  );
}

/**
 * El detalle de un movimiento, con sus comprobantes. En un préstamo, además, su historial (mejora 70): el costo con las mismas
 * órdenes, los abonos que lo pagaron (cada uno con los suyos) y lo pendiente.
 */
function DetalleMovimiento({ fila, alCerrar, alEditar }: { fila: FilaMovGrupo; alCerrar: () => void; alEditar?: () => void }) {
  const h = fila.historial;
  const tipo = fila.naturaleza === "aporte" ? "Aporte de capital" : etiquetaTipoGrupo(fila.tipo);
  return (
    <Ventana abierto alCerrar={alCerrar} lado="derecha" ancho="lg" titulo={<span className="text-lg font-semibold">{tipo} · {fila.concepto}</span>}>
      <div className="flex flex-col gap-4 p-5 text-sm">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3">
          <Dato etiqueta={h ? "Prestado" : "Monto"}>
            <span className={`font-semibold ${claseCifra}`}>{dinero2(h ? fila.monto : Math.abs(fila.monto))}</span>
          </Dato>
          {h ? (
            <Dato etiqueta="Pendiente">
              <span className={`font-semibold ${claseCifra}`}>{dinero2(h.pendiente)}</span>
            </Dato>
          ) : (
            <Dato etiqueta="Origen">{ORIGEN[fila.origen]}</Dato>
          )}
          {h && (
            <Dato etiqueta="Costo total">
              <span className={claseCifra}>
                {dinero2(h.costoTotal)}
                {h.costoPct !== null && h.costoTotal > 0 ? ` · ${(h.costoPct * 100).toFixed(1)} % del capital` : ""}
              </span>
            </Dato>
          )}
          <Dato etiqueta="Quién">
            {fila.naturaleza === "aporte"
              ? `${fila.acreedor} aporta a ${fila.deudor}`
              : fila.tipo === "abono"
                ? `${fila.deudor} le abona a ${fila.acreedor}`
                : `${fila.deudor} debe a ${fila.acreedor}`}
          </Dato>
          <Dato etiqueta="Fecha">{fechaCorta(fila.fecha)}</Dato>
          <Dato etiqueta="Vence">{fila.vence ? fechaCorta(fila.vence) : SIN_DATO}</Dato>
          <Dato etiqueta="Órdenes de compra" ancho>
            {fila.ordenes || SIN_DATO}
          </Dato>
          <Dato etiqueta="Soporte" ancho>
            {fila.soporte || SIN_DATO}
          </Dato>
          {fila.medio && (
            <Dato etiqueta="Medio" ancho>
              {fila.medio}
            </Dato>
          )}
          {fila.nota && (
            <Dato etiqueta="Nota" ancho>
              {fila.nota}
            </Dato>
          )}
        </dl>
        <section aria-labelledby="det-comprobantes" className="flex flex-col gap-1">
          <h3 id="det-comprobantes" className="text-xs font-semibold">
            Comprobantes de este movimiento
          </h3>
          {fila.comprobantes.length ? <ListaComprobantes lista={fila.comprobantes} /> : <p className="text-muted-foreground">Todavía no tiene comprobante.</p>}
          {alEditar && (
            <button type="button" onClick={alEditar} className={`self-start rounded-md border border-border px-2 py-0.5 text-xs hover:bg-muted ${anilloFoco}`}>
              {fila.comprobantes.length ? "Editar movimiento" : "Editar y agregar comprobante"}
            </button>
          )}
        </section>
        {h && (
          <>
            <section aria-labelledby="hist-costos" className="flex flex-col gap-1">
              <h3 id="hist-costos" className="text-xs font-semibold">
                Costos (mismas órdenes)
              </h3>
              {h.costos.length ? (
                <ul className="divide-y divide-border rounded-md border border-border">
                  {h.costos.map((c, i) => (
                    <LineaHistorial key={i} texto={`${fechaCorta(c.fecha)} · ${c.concepto}`} monto={c.monto} comprobantes={c.comprobantes} />
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground">{fila.ordenes ? "Sin costos registrados para estas órdenes." : "Sin órdenes: no se puede emparejar su costo."}</p>
              )}
            </section>
            <section aria-labelledby="hist-abonos" className="flex flex-col gap-1">
              <h3 id="hist-abonos" className="text-xs font-semibold">
                Abonos que lo pagaron (retorno)
              </h3>
              {h.abonos.length ? (
                <ul className="divide-y divide-border rounded-md border border-border">
                  {h.abonos.map((a, i) => (
                    <LineaHistorial key={i} texto={fechaCorta(a.fecha)} monto={a.monto} comprobantes={a.comprobantes} />
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground">Todavía no tiene abonos.</p>
              )}
              <p className="text-xs text-muted-foreground">Los abonos de un par pagan primero lo que vence antes.</p>
            </section>
          </>
        )}
      </div>
    </Ventana>
  );
}

export function TablaMovimientosGrupo({ filas, partes, hoy, puedeEscribir, conComprobantes }: { filas: FilaMovGrupo[]; partes: Opcion[]; hoy: string; puedeEscribir: boolean; conComprobantes: boolean }) {
  // Se guarda el id, no la fila: al guardar algo, la ventana muestra lo recién leído.
  const [detalle, setDetalle] = useState<string | null>(null);
  const [editando, setEditando] = useState<string | null>(null);
  const abierta = filas.find((f) => f.id === detalle);
  const editada = filas.find((f) => f.id === editando);
  const editar = (id: string) => {
    setDetalle(null);
    setEditando(id);
  };
  return (
    <>
      {abierta && <DetalleMovimiento fila={abierta} alCerrar={() => setDetalle(null)} alEditar={puedeEscribir ? () => editar(abierta.id) : undefined} />}
      {editada && <EditarMovimiento key={editada.id} m={editada} partes={partes} hoy={hoy} conComprobantes={conComprobantes} alCerrar={() => setEditando(null)} />}
      <TablaDatos
        def={DEF}
        filas={filas}
        columnas={COLUMNAS}
        contexto={{ verDetalle: setDetalle }}
        iconos={ICONOS}
        nombre={NOMBRE}
        claveFila={(r) => r.id}
        accionPrincipal={puedeEscribir ? <CrearMovimientoPanel partes={partes} hoy={hoy} conComprobantes={conComprobantes} /> : undefined}
        accion={
          puedeEscribir
            ? {
                etiqueta: "",
                render: (r) => (
                  <span className="flex items-center gap-1">
                    <button type="button" onClick={() => editar(r.id)} aria-label={`Editar el movimiento «${r.concepto}»`} className={`rounded-md border border-border px-2 py-0.5 text-xs hover:bg-muted ${anilloFoco}`}>
                      Editar
                    </button>
                    <Eliminar fila={r} />
                  </span>
                ),
              }
            : undefined
        }
        abrirFila={{ etiqueta: (r) => (r.historial ? `Ver el historial del préstamo «${r.concepto}»` : `Ver el movimiento «${r.concepto}»`), alAbrir: (r) => setDetalle(r.id) }}
        ariaLabel="Movimientos de préstamos del grupo"
        vacio="Todavía no hay movimientos. Regístralos con «Agregar» o importa las listas de ClickUp."
      />
    </>
  );
}
