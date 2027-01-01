"use client";

import { etiquetaQuienPaga, sinPersona } from "@/lib/compras/pagos-finanzas";
import { useRef, useState, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { anilloFoco } from "@/components/ui/field";
import { Seccion } from "@/components/ui/seccion-ficha";
import { useToast } from "@/components/ui/toast";
import { Tooltip } from "@/components/ui/tooltip";
import { Ventana } from "@/components/ui/ventana";
import { formatearFecha, formatearMoneda } from "@/lib/formato";
import { CalendarioIcon, ComprasIcon, FlechaAbajoIcon, FlechaArribaIcon, GastoIcon } from "@/lib/nav-icons";
import { colorEstado, colorEtapa, etiquetaEstado, etiquetaEtapa, MONEDA_COMPRAS, numeroOC, otrosProductos, valorUnitario, type FilaCompra } from "./def-compras";
import { ActividadCompra } from "./actividad-compra";
import { CajasProveedorCompraBloque } from "./cajas-proveedor-compra";
import { EspecificacionesCompra } from "./especificaciones-compra";
import { LlegadaDePagoBloque } from "./llegada-pago-compra";
import { PagosProveedorCompraBloque } from "./pagos-proveedor-compra";
import { FotoAmpliable } from "@/components/competencia/piezas-competencia";
import { CopiarCotizacionBoton } from "./copiar-cotizacion";
import { AnularCompraBoton, AvisoAnulada } from "./eliminar-compra-boton";
import { FormularioCompra } from "./formulario-compra";
import { ProductosCompra } from "./productos-compra";
import { PastillaTienda } from "./tiendas";
import { DatoGobernado, usePuedeAccion } from "./restricciones-contexto";
import { ConMasProductos } from "./mas-productos";
import { useListasEspacio } from "@/components/espacio-contexto";

function Dato({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
      <dd className="text-sm break-words">{children}</dd>
    </div>
  );
}

const SIN_DATO = <span className="text-muted-foreground">—</span>;

function BotonNavegar({ texto, icono: Icono, activo, alHacerClic }: {
  texto: string;
  icono: typeof FlechaArribaIcon;
  activo: boolean;
  alHacerClic: () => void;
}) {
  return (
    <Tooltip texto={texto}>
      <button
        type="button"
        aria-label={texto}
        aria-disabled={!activo}
        onClick={() => activo && alHacerClic()}
        className={`flex h-9 w-9 items-center justify-center border border-border bg-card text-foreground ${anilloFoco} !rounded-md ${
          activo ? "hover:bg-muted" : "cursor-default opacity-40"
        }`}
      >
        <Icono className="h-4 w-4" />
      </button>
    </Tooltip>
  );
}

/** Los datos de una compra solo para leer: lo que ve quien no tiene permiso de escritura en Compras. */
function DatosDeLaCompra({ compra, codigoPais }: { compra: FilaCompra; codigoPais: string }) {
  const { principal } = useListasEspacio();
  const quien = (v: string | null) => (principal ? etiquetaQuienPaga(v) : sinPersona(etiquetaQuienPaga(v)));
  const dinero = (valor: number | null) => (valor !== null ? formatearMoneda(valor, codigoPais) : SIN_DATO);
  const fecha = (valor: string | null) => (valor ? formatearFecha(valor) : SIN_DATO);
  const nombre = compra.lineas[0]?.nombre ?? "el producto";
  return (
    <div className="flex flex-col divide-y divide-border border-t border-border p-5">
      <Seccion icono={ComprasIcon} titulo="Compra">
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Dato etiqueta="Foto comercial">
            <ConMasProductos n={otrosProductos(compra.lineas)}>
              <FotoAmpliable url={compra.fotoComercial} nombre={nombre} tam="h-32 w-32" />
            </ConMasProductos>
          </Dato>
          <Dato etiqueta="Foto real del producto">
            <FotoAmpliable url={compra.fotoUrl} nombre={nombre} tam="h-32 w-32" />
          </Dato>
        </dl>
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Dato etiqueta="Estado">
            <Badge color={colorEstado(compra.estado)}>{etiquetaEstado(compra.estado)}</Badge>
          </Dato>
          <DatoGobernado clave="proveedor"><Dato etiqueta="Proveedor">{compra.proveedor || SIN_DATO}</Dato></DatoGobernado>
          <DatoGobernado clave="agente"><Dato etiqueta="Agente de envío">{compra.agenteEnvio || SIN_DATO}</Dato></DatoGobernado>
          <Dato etiqueta="Tipo de venta">{compra.ventaImportacion ? "Venta de importación" : "Proveeduría"}</Dato>
          <DatoGobernado clave="tienda"><Dato etiqueta="Destino">{compra.tiendas.length ? <span className="flex flex-wrap gap-1">{compra.tiendas.map((t) => <PastillaTienda key={t} nombre={t} />)}</span> : SIN_DATO}</Dato></DatoGobernado>
        </dl>
      </Seccion>
      <Seccion icono={GastoIcon} titulo="Cantidad y pagos">
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Dato etiqueta="Cantidad total">{compra.qtyTotal ?? SIN_DATO}</Dato>
          <DatoGobernado clave="monto"><Dato etiqueta="Monto Total">{dinero(compra.montoTotal)}</Dato></DatoGobernado>
          <DatoGobernado clave="unitario"><Dato etiqueta="Valor Unitario">{dinero(valorUnitario(compra))}</Dato></DatoGobernado>
          <DatoGobernado clave="pago1"><Dato etiqueta="Primer Pago">{dinero(compra.primerPago)}</Dato></DatoGobernado>
          <DatoGobernado clave="pago1"><Dato etiqueta="Quién paga el 1.er pago">{quien(compra.pago1Quien)}</Dato></DatoGobernado>
          <DatoGobernado clave="pago2"><Dato etiqueta="Segundo Pago">{dinero(compra.segundoPago)}</Dato></DatoGobernado>
          <DatoGobernado clave="pago2"><Dato etiqueta="Quién paga el 2.º pago">{quien(compra.pago2Quien)}</Dato></DatoGobernado>
          <DatoGobernado clave="pagado"><Dato etiqueta="Pagado a Proveedor">{dinero(compra.pagadoAProveedor)}</Dato></DatoGobernado>
          <Dato etiqueta="Factura">{compra.factura ? "Sí" : "No"}</Dato>
          <Dato etiqueta="Financiamiento">{compra.financiamiento ? "Sí" : "No"}</Dato>
        </dl>
      </Seccion>
      <Seccion icono={CalendarioIcon} titulo="Fechas">
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <DatoGobernado clave="limite"><Dato etiqueta="Fecha límite">{fecha(compra.fechaLimite)}</Dato></DatoGobernado>
          <Dato etiqueta="Fecha llegada a puerto">{fecha(compra.fechaLlegadaPuerto)}</Dato>
          <Dato etiqueta="Recepcionado (Despacho)">{fecha(compra.recepcionadoEl)}</Dato>
          <Dato etiqueta="Fecha de llegada">{fecha(compra.fechaLlegada)}</Dato>
          <DatoGobernado clave="pago1"><Dato etiqueta="Fecha de Pago (1)">{fecha(compra.fechaPago1)}</Dato></DatoGobernado>
          <DatoGobernado clave="pago2"><Dato etiqueta="Fecha de Pago (2)">{fecha(compra.fechaPago2)}</Dato></DatoGobernado>
          <Dato etiqueta="Fecha de Envío">{fecha(compra.fechaEnvio)}</Dato>
          <Dato etiqueta="Planificación">{compra.planificacion || SIN_DATO}</Dato>
        </dl>
      </Seccion>
    </div>
  );
}

/**
 * Ficha de una compra: el panel a la derecha que se abre al pulsar su fila (igual que `FichaCuenta`), con
 * flechas para pasar a la compra de arriba o de abajo en el orden de la tabla. Con permiso de escritura la
 * ficha ya es el formulario: «Guardar cambios» y «Cancelar» aparecen junto a la cabecera solo con cambios sin
 * guardar, y «Eliminar» siempre. Sin permiso, solo se leen los datos.
 */
export function FichaCompra({
  compra,
  orden,
  paises,
  puedeEscribir,
  alIr,
  alCerrar,
  comentarioResaltado,
  tiendas,
  etiquetas,
  colores,
}: {
  /** El comentario al que lleva un aviso «Para ti» (se señala y se muestra). */
  comentarioResaltado?: string | null;
  /** Las tiendas que ya existen en otras compras, para elegir en el campo Tienda. */
  tiendas?: string[];
  /** Las etiquetas que ya existen y sus colores, para el campo Etiquetas. */
  etiquetas?: string[];
  colores?: Record<string, string>;
  /** La compra que se ve; sin ella el panel está cerrado. */
  compra: FilaCompra | undefined;
  /** Las claves de las compras en el orden de la tabla. */
  orden: string[];
  paises: { id: string; codigo: string; nombre: string }[];
  puedeEscribir: boolean;
  alIr: (id: string) => void;
  alCerrar: () => void;
}) {
  const { mostrarToast } = useToast();
  const puedeCotizar = usePuedeAccion("cotizacion");
  const puedeAnular = usePuedeAccion("anular");
  const puedeComentar = usePuedeAccion("comentar");
  const [guardando, setGuardando] = useState(false);
  const [sinGuardarId, setSinGuardarId] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const raiz = useRef<HTMLDivElement>(null);
  const sinGuardar = !!compra && sinGuardarId === compra.id;

  function puedeDescartar() {
    return !sinGuardar || confirm("Hay cambios sin guardar. ¿Descartarlos?");
  }

  function enfocarPrimerCampo() {
    requestAnimationFrame(() => raiz.current?.querySelector<HTMLElement>("[data-enfocar]")?.focus());
  }

  function cerrar() {
    if (guardando || !puedeDescartar()) return;
    setSinGuardarId(null);
    alCerrar();
  }

  function irA(id: string) {
    if (guardando || !puedeDescartar()) return;
    setSinGuardarId(null);
    alIr(id);
  }

  function alGuardar() {
    setGuardando(false);
    setSinGuardarId(null);
    mostrarToast("Cambios guardados");
    enfocarPrimerCampo();
  }

  function alCancelar() {
    setSinGuardarId(null);
    setVersion((v) => v + 1);
    enfocarPrimerCampo();
  }

  const indice = compra ? orden.indexOf(compra.id) : -1;
  const anterior = indice > 0 ? orden[indice - 1] : null;
  const siguiente = indice >= 0 && indice < orden.length - 1 ? orden[indice + 1] : null;

  return (
    <Ventana
      abierto={!!compra}
      alCerrar={cerrar}
      lado="derecha"
      ancho="lg"
      titulo={
        compra && (
          <>
            <span className="text-lg font-semibold tabular-nums">{numeroOC(compra.numero)}</span>
            <Badge color={colorEtapa(compra.etapa)}>{etiquetaEtapa(compra.etapa)}</Badge>
            <Badge color={colorEstado(compra.estado)}>{etiquetaEstado(compra.estado)}</Badge>
            {compra.anulada && <Badge tone="destructive">Anulada</Badge>}
          </>
        )
      }
      navegacion={
        <>
          <BotonNavegar texto="Compra anterior" icono={FlechaArribaIcon} activo={!!anterior && !guardando} alHacerClic={() => anterior && irA(anterior)} />
          <BotonNavegar texto="Compra siguiente" icono={FlechaAbajoIcon} activo={!!siguiente && !guardando} alHacerClic={() => siguiente && irA(siguiente)} />
        </>
      }
    >
      {compra && (
        <div ref={raiz} className="flex flex-1 flex-col">
          <AvisoAnulada compra={compra} puedeEscribir={puedeEscribir && puedeAnular} />
          {puedeEscribir ? (
            <FormularioCompra
              key={`${compra.id}-${version}`}
              vista={compra.paisCodigo ?? "importacion"}
              paises={paises}
              compra={compra}
              tiendas={tiendas}
              etiquetas={etiquetas}
              colores={colores}
              botonesArriba
              acciones={
                <>
                  {puedeCotizar && <CopiarCotizacionBoton compraId={compra.id} />}
                  {!compra.anulada && puedeAnular && <AnularCompraBoton id={compra.id} nombre={numeroOC(compra.numero)} alAnular={alCerrar} />}
                </>
              }
              alGuardar={alGuardar}
              alCancelar={alCancelar}
              alCambiarGuardando={setGuardando}
              alModificar={() => setSinGuardarId(compra.id)}
              // Los productos van arriba, en el bloque «Compra» debajo de Etiquetas (solo compras de país).
              productos={compra.tipo === "pais" ? <ProductosCompra key={`productos-${compra.id}`} compraId={compra.id} puedeEscribir incrustado /> : undefined}
            />
          ) : (
            <>
              {puedeCotizar && (
                <div className="flex gap-2 px-5 pt-4">
                  <CopiarCotizacionBoton compraId={compra.id} />
                </div>
              )}
              <DatosDeLaCompra compra={compra} codigoPais={MONEDA_COMPRAS} />
            </>
          )}
          {/* A solo lectura no hay formulario: los productos se ven al final, como antes. */}
          {!puedeEscribir && compra.tipo === "pais" && <ProductosCompra key={`productos-${compra.id}`} compraId={compra.id} puedeEscribir={false} />}
          {puedeEscribir && compra.etapa === "en_bodega" && <LlegadaDePagoBloque key={`llegada-pago-${compra.id}`} compraId={compra.id} />}
          <EspecificacionesCompra notas={compra.especificaciones} />
          <CajasProveedorCompraBloque key={`cajas-${compra.id}`} compraId={compra.id} />
          <PagosProveedorCompraBloque key={`pagos-${compra.id}`} compraId={compra.id} />
          <ActividadCompra key={compra.id} id={compra.id} puedeComentar={puedeEscribir && puedeComentar} comentarioResaltado={comentarioResaltado} />
        </div>
      )}
    </Ventana>
  );
}
