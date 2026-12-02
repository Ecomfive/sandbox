"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import type { IconoComp } from "@/components/tabla/botones-vista";
import { TablaDatos, type ColumnaTabla } from "@/components/tabla/tabla-datos";
import { claseCifra } from "@/components/af4/estilos-af4";
import { Campo } from "@/components/ui/campo-ficha";
import { anilloFoco, fieldClass } from "@/components/ui/field";
import { FichaCrear } from "@/components/ui/ficha-crear";
import { Seccion } from "@/components/ui/seccion-ficha";
import { Ventana } from "@/components/ui/ventana";
import { useToast } from "@/components/ui/toast";
import { dinero2, SIN_DATO } from "@/lib/af4/formato";
import { fechaCorta } from "@/lib/af4/fecha";
import { CalendarioIcon, EstadoIcon, MundoIcon, PedidoIcon, PersonaIcon } from "@/lib/nav-icons";
import { ETIQUETA_ESTADO_FIN, type EstadoFinanciamiento } from "@/lib/finanzas/financiamientos";
import type { DefTabla } from "@/lib/tabla/motor";
import type { NombreFilas } from "@/lib/tabla/pie";
import { ConfirmarEnFila } from "../../confirmar-en-fila";
import { cambiarPaisesFinanciamiento, confirmarPagadores, crearFinanciamiento, eliminarPagoFinanciamiento, registrarPagoFinanciamiento } from "./actions";
import { ImportarClickup, ImportarEstadoCuenta } from "./importar-financiamientos";

export interface PagoFila {
  id: string;
  fecha: string;
  monto: number;
  paisPaga: string | null;
  paisPagaNombre: string | null;
  cruce: number;
}

export interface FilaFinanciamiento {
  clave: string;
  nombre: string;
  ordenes: string[];
  financista: string;
  paisFinanciado: string | null;
  paisFinanciadoNombre: string | null;
  paisPaga: string | null;
  paisPagaNombre: string | null;
  fecha: string;
  vence: string | null;
  inversion: number;
  costo: number;
  porcentaje: number | null;
  retorno: number;
  pagado: number;
  pendiente: number;
  estado: EstadoFinanciamiento;
  cruces: number;
  origen: string;
  pagos: PagoFila[];
}

export type Pais = { codigo: string; nombre: string };
type Opcion = { id: string; nombre: string };

const PUNTO: Record<EstadoFinanciamiento, string> = {
  pagado: "bg-success",
  parcial: "bg-info",
  por_pagar: "bg-muted-foreground",
  vencido: "bg-destructive",
  por_confirmar: "bg-warning",
};

function Estado({ estado }: { estado: EstadoFinanciamiento }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${PUNTO[estado]}`} />
      {ETIQUETA_ESTADO_FIN[estado]}
    </span>
  );
}

const DEF: DefTabla<FilaFinanciamiento> = {
  clave: "tesoreria-financiamientos",
  campos: [
    { id: "nombre", etiqueta: "Orden", tipo: "texto", valor: (r) => `${r.nombre} ${r.ordenes.join(" ")}` },
    { id: "estado", etiqueta: "Estado", tipo: "seleccion", valores: (r) => [ETIQUETA_ESTADO_FIN[r.estado]], agrupable: true },
    { id: "pais", etiqueta: "País del financiamiento", tipo: "seleccion", valores: (r) => [r.paisFinanciadoNombre ?? "Sin país"], agrupable: true },
    { id: "paga", etiqueta: "País que paga", tipo: "seleccion", valores: (r) => [r.paisPagaNombre ?? "Por confirmar"], agrupable: true },
    { id: "financista", etiqueta: "Financista", tipo: "seleccion", valores: (r) => [r.financista], agrupable: true },
    { id: "anio", etiqueta: "Año", tipo: "seleccion", valores: (r) => [r.fecha.slice(0, 4)], agrupable: true },
  ],
  vistaInicial: { agrupar: "estado" },
};
const NOMBRE: NombreFilas = { singular: "financiamiento", plural: "financiamientos" };
const ICONOS: Record<string, IconoComp> = { nombre: PedidoIcon, estado: EstadoIcon, pais: MundoIcon, paga: MundoIcon, financista: PersonaIcon, anio: CalendarioIcon };
const suma = (filas: FilaFinanciamiento[], f: (r: FilaFinanciamiento) => number) => dinero2(filas.reduce((a, r) => a + f(r), 0));

const COLUMNAS: ColumnaTabla<FilaFinanciamiento, null>[] = [
  { id: "nombre", label: "Orden", ocultable: false, render: (r) => r.nombre },
  { id: "pais", label: "País del financiamiento", ocultable: true, render: (r) => r.paisFinanciadoNombre ?? SIN_DATO },
  { id: "paga", label: "País que paga", ocultable: true, render: (r) =>
      r.paisPagaNombre ?? (
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="size-2 rounded-full bg-warning" />
          Por confirmar
        </span>
      ),
  },
  { id: "fecha", label: "Pago al proveedor", ocultable: true, render: (r) => fechaCorta(r.fecha) },
  { id: "vence", label: "Devolver el", ocultable: true, render: (r) => (r.vence ? fechaCorta(r.vence) : SIN_DATO) },
  { id: "inversion", label: "Inversión", ocultable: true, clase: `text-right ${claseCifra}`, render: (r) => dinero2(r.inversion), total: (f) => suma(f, (r) => r.inversion) },
  { id: "porcentaje", label: "%", ocultable: true, clase: `text-right ${claseCifra}`, render: (r) => (r.porcentaje === null ? SIN_DATO : `${r.porcentaje} %`) },
  { id: "costo", label: "Costo", ocultable: true, clase: `text-right ${claseCifra}`, render: (r) => dinero2(r.costo), total: (f) => suma(f, (r) => r.costo) },
  { id: "retorno", label: "Retorno", ocultable: true, clase: `text-right ${claseCifra}`, render: (r) => dinero2(r.retorno), total: (f) => suma(f, (r) => r.retorno) },
  { id: "pendiente", label: "Pendiente", ocultable: false, clase: `text-right ${claseCifra}`, render: (r) => dinero2(r.pendiente), total: (f) => suma(f, (r) => r.pendiente) },
  { id: "estado", label: "Estado", ocultable: false, render: (r) => <Estado estado={r.estado} /> },
  { id: "financista", label: "Financista", ocultable: true, oculta: true, render: (r) => r.financista },
];

function ListaPaises({ id, name, paises, valor, vacio, requerido, alCambiar }: { id: string; name?: string; paises: Pais[]; valor?: string; vacio?: string; requerido?: boolean; alCambiar?: (v: string) => void }) {
  return (
    <select
      id={id}
      name={name}
      required={requerido}
      {...(alCambiar ? { value: valor ?? "", onChange: (e: React.ChangeEvent<HTMLSelectElement>) => alCambiar(e.target.value) } : { defaultValue: valor ?? "" })}
      className={`${fieldClass} w-full`}
    >
      {vacio !== undefined && <option value="">{vacio}</option>}
      {paises.map((p) => (
        <option key={p.codigo} value={p.codigo}>
          {p.nombre}
        </option>
      ))}
    </select>
  );
}

function NuevoFinanciamiento({ paises, financistas, hoy }: { paises: Pais[]; financistas: Opcion[]; hoy: string }) {
  return (
    <FichaCrear titulo="Nuevo financiamiento" etiquetaBoton="Nuevo financiamiento" etiquetaCrear="Guardar financiamiento" action={crearFinanciamiento} mensajeExito="Financiamiento guardado">
      {({ faltante, invalido }) => (
        <>
          <Seccion icono={PedidoIcon} titulo="Qué se financió">
            <Campo etiqueta="Financista" id="fin-financista" obligatorio faltante={faltante}>
              <select id="fin-financista" name="financista_id" required defaultValue={financistas[0]?.id ?? ""} className={`${fieldClass} w-full`}>
                {financistas.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.nombre}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo etiqueta="Órdenes de compra" id="fin-ordenes" obligatorio faltante={faltante}>
              <input id="fin-ordenes" name="ordenes" required data-enfocar aria-invalid={invalido("fin-ordenes")} placeholder="Ej: ECOM03-0016" className={`${fieldClass} w-full`} />
            </Campo>
            <Campo etiqueta="Inversión (USD)" id="fin-inversion" obligatorio faltante={faltante} mensaje="Debe ser mayor a cero">
              <input id="fin-inversion" name="inversion" type="number" step="0.01" min="0.01" required inputMode="decimal" aria-invalid={invalido("fin-inversion")} placeholder="Ej: 1950.00" className={`${fieldClass} w-full tabular-nums`} />
            </Campo>
            <Campo etiqueta="Porcentaje que cobra" id="fin-pct" obligatorio faltante={faltante}>
              <input id="fin-pct" name="porcentaje" type="number" step="0.01" min="0" max="500" required defaultValue="20" inputMode="decimal" className={`${fieldClass} w-full tabular-nums`} />
            </Campo>
          </Seccion>
          <Seccion icono={MundoIcon} titulo="Países">
            <Campo etiqueta="País del financiamiento (vacío = el de la orden)" id="fin-pais">
              <ListaPaises id="fin-pais" name="pais_financiado" paises={paises} vacio="El de la orden" />
            </Campo>
            <Campo etiqueta="País que paga" id="fin-paga">
              <ListaPaises id="fin-paga" name="pais_paga" paises={paises} valor="PA" />
            </Campo>
          </Seccion>
          <Seccion icono={CalendarioIcon} titulo="Fechas">
            <Campo etiqueta="Pago al proveedor" id="fin-fecha" obligatorio faltante={faltante}>
              <input id="fin-fecha" name="fecha" type="date" required defaultValue={hoy} className={`${fieldClass} w-full`} />
            </Campo>
            <Campo etiqueta="Devolverle el" id="fin-vence">
              <input id="fin-vence" name="vence" type="date" className={`${fieldClass} w-full`} />
            </Campo>
          </Seccion>
        </>
      )}
    </FichaCrear>
  );
}

function FichaFinanciamiento({ fila, paises, hoy, puedeEscribir, alCerrar }: { fila: FilaFinanciamiento; paises: Pais[]; hoy: string; puedeEscribir: boolean; alCerrar: () => void }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [pendiente, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [paisFin, setPaisFin] = useState(fila.paisFinanciado ?? "");
  const [paisPaga, setPaisPaga] = useState(fila.paisPaga ?? "");
  const [pagoPais, setPagoPais] = useState(fila.paisPaga ?? "PA");
  const fechaPago = fila.vence && fila.vence <= hoy ? fila.vence : hoy;
  const cambioPaises = paisFin !== (fila.paisFinanciado ?? "") || paisPaga !== (fila.paisPaga ?? "");
  const nombre = (c: string) => paises.find((p) => p.codigo === c)?.nombre ?? c;

  return (
    <Ventana abierto alCerrar={alCerrar} lado="derecha" ancho="lg" titulo={<span className="text-lg font-semibold">Financiamiento · {fila.nombre}</span>}>
      <div className="flex flex-col gap-5 p-5 text-sm">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3">
          <Dato titulo="Estado">
            <Estado estado={fila.estado} />
          </Dato>
          <Dato titulo="Financista">{fila.financista}</Dato>
          <Dato titulo="Inversión" cifra>
            {dinero2(fila.inversion)}
          </Dato>
          <Dato titulo={`Costo${fila.porcentaje !== null ? ` (${fila.porcentaje} %)` : ""}`} cifra>
            {dinero2(fila.costo)}
          </Dato>
          <Dato titulo="Retorno" cifra>
            {dinero2(fila.retorno)}
          </Dato>
          <Dato titulo="Pendiente" cifra>
            {dinero2(fila.pendiente)}
          </Dato>
          <Dato titulo="Pago al proveedor">{fechaCorta(fila.fecha)}</Dato>
          <Dato titulo="Devolverle el">{fila.vence ? fechaCorta(fila.vence) : SIN_DATO}</Dato>
          <div className="col-span-2">
            <dt className="text-xs text-muted-foreground">Órdenes de compra</dt>
            <dd>{fila.ordenes.join(", ") || SIN_DATO}</dd>
          </div>
        </dl>
        <p className="text-xs text-muted-foreground">El costo entra solo al costo del producto de cada orden (Costos de producto · financiamiento).</p>

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        <section aria-labelledby="fin-paises" className="flex flex-col gap-2">
          <h3 id="fin-paises" className="text-xs font-semibold">
            Países
          </h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo etiqueta="País del financiamiento" id="ficha-pais">
              <ListaPaises id="ficha-pais" paises={paises} valor={paisFin} vacio="Elegir" alCambiar={setPaisFin} />
            </Campo>
            <Campo etiqueta="País que paga" id="ficha-paga">
              <ListaPaises id="ficha-paga" paises={paises} valor={paisPaga} vacio="Por confirmar" alCambiar={setPaisPaga} />
            </Campo>
          </div>
          {paisFin && paisPaga && paisFin !== paisPaga && (
            <p className="text-xs text-muted-foreground">
              Cada pago lo cobra {nombre(paisPaga)} a {nombre(paisFin)}: queda en sus cuentas por cobrar y por pagar.
            </p>
          )}
          {puedeEscribir && cambioPaises && (
            <div className="flex justify-end">
              <button
                type="button"
                disabled={pendiente || !paisFin}
                onClick={() =>
                  start(async () => {
                    setError(null);
                    const r = await cambiarPaisesFinanciamiento(fila.clave, paisFin, paisPaga);
                    if (r.error) return setError(r.error);
                    mostrarToast("Países guardados", "success");
                    router.refresh();
                  })
                }
                className={`rounded-md bg-foreground px-3 py-1.5 text-xs font-medium text-background disabled:opacity-50 ${anilloFoco}`}
              >
                {pendiente ? "Guardando…" : "Guardar países"}
              </button>
            </div>
          )}
        </section>

        <section aria-labelledby="fin-pagos" className="flex flex-col gap-2">
          <h3 id="fin-pagos" className="text-xs font-semibold">
            Pagos al financista
          </h3>
          {fila.pagos.length ? (
            <ul className="divide-y divide-border rounded-md border border-border">
              {fila.pagos.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
                  <span className="w-24 shrink-0 tabular-nums">{fechaCorta(p.fecha)}</span>
                  <span className="min-w-0 flex-1">
                    Pagó {p.paisPagaNombre ?? "—"}
                    {p.cruce > 0 && <span className="block text-xs text-muted-foreground">Le cobra {dinero2(p.cruce)} a {fila.paisFinanciadoNombre ?? "el país de la compra"}</span>}
                  </span>
                  <span className={claseCifra}>{dinero2(p.monto)}</span>
                  {puedeEscribir && <ConfirmarEnFila etiqueta="Quitar" ariaLabel={`Quitar el pago del ${fechaCorta(p.fecha)}`} hecho="Pago quitado" ejecutar={() => eliminarPagoFinanciamiento(p.id)} />}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">Todavía no tiene pagos.</p>
          )}
        </section>

        {puedeEscribir && fila.pendiente > 0.005 && (
          <form
            className="flex flex-col gap-3 rounded-md border border-border p-3"
            onSubmit={(e) => {
              e.preventDefault();
              const datos = new FormData(e.currentTarget);
              start(async () => {
                setError(null);
                const r = await registrarPagoFinanciamiento(fila.clave, String(datos.get("fecha") ?? ""), String(datos.get("monto") ?? ""), pagoPais);
                if (r.error) return setError(r.error);
                mostrarToast("Pago registrado", "success");
                router.refresh();
                alCerrar();
              });
            }}
          >
            <h3 className="text-xs font-semibold">Registrar un pago</h3>
            <div className="grid gap-3 sm:grid-cols-3">
              <Campo etiqueta="Fecha" id="pago-fecha" obligatorio>
                <input id="pago-fecha" name="fecha" type="date" required defaultValue={fechaPago} className={`${fieldClass} w-full`} />
              </Campo>
              <Campo etiqueta="Monto (USD)" id="pago-monto" obligatorio>
                <input id="pago-monto" name="monto" type="number" step="0.01" min="0.01" required defaultValue={fila.pendiente.toFixed(2)} inputMode="decimal" className={`${fieldClass} w-full tabular-nums`} />
              </Campo>
              <Campo etiqueta="Quién pagó" id="pago-pais" obligatorio>
                <ListaPaises id="pago-pais" paises={paises} valor={pagoPais} alCambiar={setPagoPais} requerido />
              </Campo>
            </div>
            {fila.paisFinanciado && pagoPais !== fila.paisFinanciado && (
              <p className="text-xs text-muted-foreground">
                {nombre(pagoPais)} pagó por {fila.paisFinanciadoNombre}: se crea la cuenta por cobrar de {nombre(pagoPais)} y la cuenta por pagar de {fila.paisFinanciadoNombre}.
              </p>
            )}
            <div className="flex justify-end">
              <button type="submit" disabled={pendiente} className={`rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background disabled:opacity-50 ${anilloFoco}`}>
                {pendiente ? "Guardando…" : "Registrar pago"}
              </button>
            </div>
          </form>
        )}
      </div>
    </Ventana>
  );
}

function Dato({ titulo, cifra, children }: { titulo: string; cifra?: boolean; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{titulo}</dt>
      <dd className={cifra ? `font-semibold ${claseCifra}` : ""}>{children}</dd>
    </div>
  );
}

/** La barra de lo marcado: confirmar quién pagó lo pendiente de varios financiamientos de una vez. */
function BarraConfirmar({ marcadas, quitar, paises }: { marcadas: FilaFinanciamiento[]; quitar: () => void; paises: Pais[] }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [pais, setPais] = useState("PA");
  const [pendiente, start] = useTransition();
  const abiertos = marcadas.filter((m) => m.pendiente > 0.005);
  const total = abiertos.reduce((a, m) => a + m.pendiente, 0);
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 text-sm shadow-lg">
      <span className="font-medium">
        {marcadas.length} marcados · {abiertos.length} con pendiente ({dinero2(total)})
      </span>
      <label className="flex items-center gap-2">
        <span>Pagó</span>
        <select value={pais} onChange={(e) => setPais(e.target.value)} className={`${fieldClass} w-40`} aria-label="País que pagó">
          {paises.map((p) => (
            <option key={p.codigo} value={p.codigo}>
              {p.nombre}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        disabled={pendiente || !abiertos.length}
        onClick={() =>
          start(async () => {
            const r = await confirmarPagadores(
              abiertos.map((m) => m.clave),
              pais,
            );
            if (r.error) return mostrarToast(r.error, "destructive");
            mostrarToast(`${r.hechos ?? 0} pagos registrados`, "success");
            quitar();
            router.refresh();
          })
        }
        className={`rounded-md bg-foreground px-3 py-1.5 text-sm font-medium text-background disabled:opacity-50 ${anilloFoco}`}
      >
        {pendiente ? "Registrando…" : "Registrar el pago de lo pendiente"}
      </button>
      <button type="button" onClick={quitar} className={`rounded-md border border-border px-3 py-1.5 ${anilloFoco}`}>
        Quitar selección
      </button>
    </div>
  );
}

export function VistaFinanciamientos({ filas, paises, financistas, hoy, puedeEscribir }: { filas: FilaFinanciamiento[]; paises: Pais[]; financistas: Opcion[]; hoy: string; puedeEscribir: boolean }) {
  const [abierta, setAbierta] = useState<string | null>(null);
  const fila = useMemo(() => filas.find((f) => f.clave === abierta) ?? null, [filas, abierta]);
  return (
    <>
      {puedeEscribir && (
        <div className="flex flex-wrap items-center gap-2">
          <ImportarClickup financistas={financistas} />
          <ImportarEstadoCuenta />
        </div>
      )}
      {fila && <FichaFinanciamiento key={fila.clave} fila={fila} paises={paises} hoy={hoy} puedeEscribir={puedeEscribir} alCerrar={() => setAbierta(null)} />}
      <TablaDatos
        def={DEF}
        filas={filas}
        columnas={COLUMNAS}
        contexto={null}
        iconos={ICONOS}
        nombre={NOMBRE}
        claveFila={(r) => r.clave}
        accionPrincipal={puedeEscribir && financistas.length ? <NuevoFinanciamiento paises={paises} financistas={financistas} hoy={hoy} /> : undefined}
        abrirFila={{ etiqueta: (r) => `Ver el financiamiento ${r.nombre}`, alAbrir: (r) => setAbierta(r.clave) }}
        seleccion={puedeEscribir ? { etiqueta: (r) => `Seleccionar el financiamiento ${r.nombre}`, barra: (m, quitar) => <BarraConfirmar marcadas={m} quitar={quitar} paises={paises} /> } : undefined}
        ariaLabel="Financiamientos"
        vacio="Todavía no hay financiamientos. Impórtalos de ClickUp o crea uno con «Nuevo financiamiento»."
      />
    </>
  );
}

