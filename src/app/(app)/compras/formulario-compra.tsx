"use client";

import { opcionesQuienPaga } from "@/lib/compras/pagos-finanzas";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { actualizarCompra, crearCompra, prepararSubidaFotoCompra, subirFotoCompraDesdeUrl, vistaPreviaCompra } from "./actions";
import { numeroOC, otrosProductos } from "./def-compras";
import { SelectorPais } from "./selector-pais";
import { PastillaTienda, useGestionEtiquetas, useTiendas } from "./tiendas";
import { useRouter } from "next/navigation";
import { EstimacionEnvio } from "./estimacion-envio";
import { PlanificacionAutomatica } from "./planificacion-automatica";
import { PrediccionFechaLimite } from "./prediccion-fecha-limite";
import { RecepcionDespacho } from "./recepcion-despacho";
import { useToast } from "@/components/ui/toast";
import { AGENTES_ENVIO, conEmoji, ESTADOS_COMPRA, etiquetaEtapa, ETAPAS_COMPRA, PROVEEDORES_COMPRA, VIAS_ENVIO, type FilaCompra } from "./def-compras";
import { BotonAccion } from "@/components/ui/boton-accion";
import { BotonCrear } from "@/components/ui/boton-crear";
import { CampoFoto } from "@/components/ui/campo-foto";
import { FotoAmpliable } from "@/components/competencia/piezas-competencia";
import { Campo } from "@/components/ui/campo-ficha";
import { fieldClass, labelClass } from "@/components/ui/field";
import { Seccion } from "@/components/ui/seccion-ficha";
import { useFaltantes } from "@/components/ui/usar-faltantes";
import { paresDeFormulario } from "@/lib/compras/cambios-ficha";
import { CampoLista } from "./campo-lista";
import { PastillaEtiqueta } from "./selector-etiquetas";
import { CampoGobernado } from "./restricciones-contexto";
import {
  CalendarioIcon,
  CheckIcon,
  CerrarIcon,
  ComprasIcon,
  GastoIcon,
} from "@/lib/nav-icons";
import { ConMasProductos } from "./mas-productos";
import { useListasEspacio } from "@/components/espacio-contexto";

/** Casilla suelta (Factura, Financiamiento): sin `Campo` porque no lleva etiqueta arriba. */
/** Una compra de Shen Zhen (el proveedor con portal): su ficha trae la nota que él lee. */
const esDeChin = (proveedor: string | null) => proveedor?.trim().toLowerCase() === "shen zhen";

function Casilla({ id, texto, defaultChecked }: { id: string; texto: string; defaultChecked?: boolean }) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-center gap-2 text-sm">
      <input id={id} type="checkbox" name={id} defaultChecked={defaultChecked} className="h-4 w-4 accent-[var(--foreground)]" />
      <span>{texto}</span>
    </label>
  );
}

/**
 * El formulario de una compra, con sus bloques (igual que `FormularioCuenta`). Sin `compra` crea (lleva el
 * país); con `compra` modifica. El precio unitario no es un campo: es una fórmula (monto ÷ cantidad, ver
 * `valorUnitario` en `def-compras.ts`), así que solo se ve en la tabla y en la ficha, nunca se escribe a mano.
 *
 * Los botones van de dos maneras, igual que en Cuentas destino. Por defecto (crear), un botón grande al final,
 * apagado mientras falte un dato obligatorio. Con `botonesArriba` (la ficha de una compra ya creada) no hay barra
 * abajo: «Guardar cambios» y «Cancelar» aparecen junto a la cabecera, solo cuando se cambió algo.
 */
export function FormularioCompra({
  vista,
  paises,
  compra,
  alGuardar,
  alCancelar,
  alCambiarGuardando,
  alModificar,
  botonesArriba,
  encabezado,
  acciones,
  productos,
  tiendas = [],
  etiquetas = [],
  colores = {},
  conProductos = false,
  comentarios,
  alCreada,
  puedeAgregarPais = false,
  proveedorInicial,
  viaInicial,
  estadoInicial = "backlog",
}: {
  /** Desde qué vista se crea: un país la deja elegida; «importacion» crea una compra de Importadora (sin país). */
  vista: string;
  paises: { id: string; codigo: string; nombre: string }[];
  compra?: FilaCompra;
  alGuardar: () => void;
  alCancelar?: () => void;
  alCambiarGuardando?: (guardando: boolean) => void;
  alModificar?: () => void;
  botonesArriba?: boolean;
  encabezado?: ReactNode;
  acciones?: ReactNode;
  /** El bloque de productos de la compra: va en el bloque «Compra», justo debajo de Etiquetas. */
  productos?: ReactNode;
  /** Las tiendas que ya existen en otras compras, para elegir (la que no esté se crea al escribirla). */
  tiendas?: string[];
  /** Compra nueva que ya lleva productos en su bloque: la QTY y el monto saldrán de ellos. */
  conProductos?: boolean;
  /** Puede modificar Configuración: «Agregar país» al final de la lista de países. */
  puedeAgregarPais?: boolean;
  /** Compra nueva desde el Portal del proveedor: el proveedor y el agente de envío ya puestos. */
  proveedorInicial?: string;
  /** Compra nueva desde Filtro de productos: la vía de envío ya elegida allá. */
  viaInicial?: string;
  /** El estado con que abre una compra nueva. */
  estadoInicial?: string;
  /** Compra nueva: el bloque de comentarios en borrador (va al final, como la actividad de la ficha). */
  comentarios?: ReactNode;
  /** Compra nueva: lo que se hace con la compra recién creada antes de cerrar (publicar los comentarios en borrador). */
  alCreada?: (id: string) => Promise<void>;
  /** Las etiquetas que ya existen y el color de cada una, para el campo Etiquetas (el mismo selector de la columna). */
  etiquetas?: string[];
  colores?: Record<string, string>;
}) {
  const quienes = opcionesQuienPaga(useListasEspacio().principal);
  const [modificado, setModificado] = useState(false);
  const gestionTiendas = useTiendas();
  const gestionEtiquetas = useGestionEtiquetas();
  const router = useRouter();
  // Los países para elegir, con los que se agreguen desde aquí mismo.
  const [listaPaises, setListaPaises] = useState(paises);
  const [subiendoFoto, setSubiendoFoto] = useState(false);
  const { formRef, completo, faltante, revisar, señalarFaltante } = useFaltantes();
  const invalido = (id: string) => (faltante === id ? true : undefined);
  const [pending, startTransition] = useTransition();
  useEffect(() => {
    alCambiarGuardando?.(pending);
  }, [pending, alCambiarGuardando]);
  const [error, setError] = useState<string | null>(null);
  const editando = !!compra;
  // Cómo estaba la ficha al abrirse: al guardar viaja junto, y el servidor escribe solo lo que se tocó (no pisa lo que otra
  // persona cambió mientras tanto). Después de guardar, lo guardado pasa a ser el punto de partida.
  const alAbrir = useRef<string | null>(null);
  useEffect(() => {
    if (editando && formRef.current) alAbrir.current = paresDeFormulario(new FormData(formRef.current));
    // Solo al abrirse: la ficha se vuelve a montar al cambiar de compra o de versión.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const esImportacion = compra ? compra.tipo === "importacion" : vista === "importacion";
  const paisInicial = compra?.paisCodigo ?? (vista !== "todos" && vista !== "importacion" ? vista : "");
  const { mostrarToast } = useToast();
  // Compra nueva: el país elegido y lo que tendrá al crearla (código del país y N.º OC), para verlo antes de crearla.
  const [pais, setPais] = useState(paisInicial);
  const [previa, setPrevia] = useState<{ codigo: string | null; numero: number } | null>(null);
  useEffect(() => {
    if (editando) return;
    const clave = esImportacion ? "importacion" : pais;
    let vigente = true;
    void vistaPreviaCompra(clave).then((p) => vigente && setPrevia(p));
    return () => {
      vigente = false;
    };
  }, [editando, esImportacion, pais]);

  function alEnviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    if (editando && alAbrir.current) formData.set("_inicial", alAbrir.current);
    setError(null);
    startTransition(async () => {
      try {
        const resultado = editando ? await actualizarCompra(formData) : await crearCompra(formData);
        if (resultado?.error) setError(resultado.error);
        else {
          // Si otra persona creó una compra del mismo país mientras tanto, el código es el siguiente libre: se avisa.
          const creado = !editando && "codigo" in resultado ? resultado.codigo : null;
          if (creado && previa?.codigo && creado !== previa.codigo) mostrarToast(`La compra quedó como ${creado}: ${previa.codigo} ya lo había tomado otra compra.`, "info");
          const idNueva = editando ? null : ((resultado as { id?: string }).id ?? null);
          if (idNueva && alCreada) await alCreada(idNueva);
          if (editando) alAbrir.current = paresDeFormulario(formData);
          const aviso = "aviso" in resultado ? resultado.aviso : undefined;
          if (aviso) mostrarToast(aviso, "info");
          setModificado(false);
          alGuardar();
        }
      } catch {
        setError("No se pudo guardar. Inténtalo de nuevo.");
      }
    });
  }

  return (
    <form
      ref={formRef}
      onSubmit={alEnviar}
      onInput={revisar}
      onChange={() => {
        revisar();
        setModificado(true);
        alModificar?.();
      }}
      aria-busy={pending}
      className="flex flex-1 flex-col"
    >
      {editando && <input type="hidden" name="id" value={compra.id} />}
      <input type="hidden" name="tipo" value={esImportacion ? "importacion" : "pais"} />

      {botonesArriba && (
        <>
          {encabezado}
          <div className="sticky top-[var(--alto-cabecera,3.8rem)] z-[5] flex flex-col gap-2 border-y border-border bg-card px-5 py-3">
            <div className="flex flex-wrap gap-2">
              {modificado && (
                <>
                  <BotonAccion type="submit" tono="oscuro" icono={CheckIcon} disabled={pending || subiendoFoto}>
                    {pending ? "Guardando..." : "Guardar cambios"}
                  </BotonAccion>
                  <BotonAccion icono={CerrarIcon} onClick={alCancelar} disabled={pending}>
                    Cancelar
                  </BotonAccion>
                </>
              )}
              {acciones}
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
        </>
      )}

      <div className="flex flex-1 flex-col divide-y divide-border p-5">
        <Seccion icono={ComprasIcon} titulo="Compra">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Campo etiqueta={conEmoji("codigo", "Código")} id="campo-codigo-compra">
              {/* El código lo pone el sistema al crear la compra (el siguiente de su país): no se escribe a mano. */}
              <input
                id="campo-codigo-compra"
                type="text"
                readOnly
                value={
                  editando
                    ? (compra?.codigo ?? "")
                    : previa
                      ? [numeroOC(previa.numero), previa.codigo ?? (esImportacion ? "" : pais ? "sin prefijo" : "elige el país")].filter(Boolean).join(" · ")
                      : "…"
                }
                className={`${fieldClass} bg-muted font-medium text-muted-foreground tabular-nums`}
              />
            </Campo>
            {esImportacion ? (
              <Campo etiqueta={conEmoji("pais", "Países de destino")} id="campo-destinos-compra">
                <input id="campo-destinos-compra" type="text" name="paises_destino" defaultValue={compra?.paisesDestino.join(", ") ?? ""} placeholder="Ej: Panamá, Costa Rica" className={fieldClass} />
              </Campo>
            ) : (
              <Campo etiqueta={conEmoji("pais", "País")} id="campo-pais-compra" obligatorio faltante={faltante}>
                <SelectorPais
                  id="campo-pais-compra"
                  nombre="pais"
                  paises={listaPaises}
                  puedeAgregar={puedeAgregarPais}
                  alAgregado={(p) => {
                    setListaPaises((l) => [...l, p]);
                    router.refresh();
                  }}
                  valor={pais}
                  invalido={invalido("campo-pais-compra")}
                  alCambiar={(c) => {
                    setPais(c);
                    setModificado(true);
                    alModificar?.();
                  }}
                />
              </Campo>
            )}
            <CampoGobernado clave="etiquetas">
              <Campo etiqueta={conEmoji("etiquetas", "Etiquetas")} id="campo-etiquetas-compra">
                <CampoLista
                  id="campo-etiquetas-compra"
                  nombre="etiquetas"
                  etiqueta="etiqueta"
                  inicial={compra?.etiquetas ?? []}
                  todas={etiquetas}
                  renderValor={(n) => <PastillaEtiqueta nombre={n} color={colores[n]} />}
                  gestion={gestionEtiquetas}
                />
              </Campo>
            </CampoGobernado>
          </div>
          {/* La foto comercial (la del producto en Producto, solo se ve) al lado de la foto real que manda el proveedor. */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {editando && (
              <div className="flex flex-col gap-1">
                <span className={labelClass}>Foto comercial</span>
                <ConMasProductos n={compra ? otrosProductos(compra.lineas) : 0}>
                  <FotoAmpliable url={compra?.fotoComercial ?? null} nombre={compra?.lineas[0]?.nombre ?? "el producto"} tam="h-16 w-16" />
                </ConMasProductos>
              </div>
            )}
            <CampoFoto
              nombreCampo="foto_url"
              etiqueta="Foto real del producto"
              valorInicial={compra?.fotoUrl ?? null}
              alCambiarSubiendo={setSubiendoFoto}
              // Quitar o cambiar la foto solo mueve el estado del campo (el input oculto no lanza ningún evento): hay que avisarlo
              // para que aparezca «Guardar cambios».
              alCambiar={() => {
                setModificado(true);
                alModificar?.();
              }}
              prepararSubida={prepararSubidaFotoCompra}
              subirDesdeUrl={subirFotoCompraDesdeUrl}
              // Al crear, la imagen se suelta en cualquier parte del panel; en la ficha, sobre el cuadro (los comentarios
              // también reciben archivos).
              soltarEnTodo={!editando}
            />
          </div>
          {productos && (
            // Los productos viven dentro del formulario solo en el espacio: guardan solos (cada campo, al salir de él), así que
            // lo que se escribe aquí no cuenta como «cambios sin guardar» de la compra y Enter no la envía.
            <div
              onChange={(e) => e.stopPropagation()}
              onInput={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") e.preventDefault();
              }}
            >
              {productos}
            </div>
          )}
          <CampoGobernado clave="via">
          <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
            <legend className="mb-1.5 text-xs font-medium text-muted-foreground">{conEmoji("viaEnvio", "Vía de envío")}</legend>
            <div className="flex flex-wrap gap-4">
              {VIAS_ENVIO.map((v) => (
                <label key={v.valor} className="flex cursor-pointer items-center gap-2 text-sm">
                  <input type="radio" name="via_envio" value={v.valor} defaultChecked={(compra ? compra.viaEnvio[0] : viaInicial) === v.valor} className="h-4 w-4 accent-[var(--foreground)]" />
                  {v.etiqueta}
                </label>
              ))}
            </div>
          </fieldset>
          </CampoGobernado>
          <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
            <legend className="mb-1.5 text-xs font-medium text-muted-foreground">{conEmoji("ventaImportacion", "Tipo de venta")}</legend>
            <div className="flex flex-wrap gap-4">
              {[
                { valor: "no", etiqueta: "Proveeduría" },
                { valor: "si", etiqueta: "Venta de importación" },
              ].map((o) => (
                <label key={o.valor} className="flex cursor-pointer items-center gap-2 text-sm">
                  <input type="radio" name="venta_importacion" value={o.valor} defaultChecked={(o.valor === "si") === !!compra?.ventaImportacion} className="h-4 w-4 accent-[var(--foreground)]" />
                  {o.etiqueta}
                </label>
              ))}
            </div>
          </fieldset>
          <Campo etiqueta={conEmoji("urlProducto", "URL del producto")} id="campo-url-compra">
            <input id="campo-url-compra" type="url" name="url_producto" defaultValue={compra?.urlProducto ?? ""} placeholder="Ej: https://www.alibaba.com/product-detail/…" className={fieldClass} />
          </Campo>
          <Campo etiqueta="Descripción" id="campo-descripcion-compra">
            <textarea id="campo-descripcion-compra" name="descripcion" rows={4} defaultValue={compra?.descripcion ?? ""} className={`${fieldClass} resize-y`} />
          </Campo>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <CampoGobernado clave="etapa">
              <Campo etiqueta={conEmoji("etapa", "Etapa")} id="campo-etapa" obligatorio faltante={faltante}>
                <select
                  id="campo-etapa"
                  name="etapa"
                  required
                  aria-invalid={invalido("campo-etapa")}
                  defaultValue={compra?.etapa ?? "cotizar"}
                  className={fieldClass}
                >
                  {ETAPAS_COMPRA.map((e) => (
                    <option key={e.valor} value={e.valor}>
                      {e.etiqueta}
                    </option>
                  ))}
                  {compra && !ETAPAS_COMPRA.some((e) => e.valor === compra.etapa) && (
                    <option value={compra.etapa}>{etiquetaEtapa(compra.etapa)}</option>
                  )}
                </select>
              </Campo>
            </CampoGobernado>
            <CampoGobernado clave="estado">
              <Campo etiqueta={conEmoji("estado", "Estado")} id="campo-estado" obligatorio faltante={faltante}>
                <select
                  id="campo-estado"
                  name="estado"
                  required
                  aria-invalid={invalido("campo-estado")}
                  defaultValue={compra?.estado ?? estadoInicial}
                  className={fieldClass}
                >
                  {ESTADOS_COMPRA.map((e) => (
                    <option key={e.valor} value={e.valor}>
                      {e.etiqueta}
                    </option>
                  ))}
                </select>
              </Campo>
            </CampoGobernado>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <CampoGobernado clave="proveedor">
              <Campo etiqueta={conEmoji("proveedor", "Proveedor")} id="campo-proveedor">
                <SelectorDeLista id="campo-proveedor" nombre="proveedor" opciones={PROVEEDORES_COMPRA} vacio="Sin proveedor" valor={compra?.proveedor ?? proveedorInicial ?? ""} />
              </Campo>
            </CampoGobernado>
            <CampoGobernado clave="agente">
              <Campo etiqueta={conEmoji("agenteEnvio", "Agente de envío")} id="campo-agente-envio">
                <SelectorDeLista id="campo-agente-envio" nombre="agente_envio" opciones={AGENTES_ENVIO} vacio="Sin agente" valor={compra?.agenteEnvio ?? proveedorInicial ?? ""} />
              </Campo>
            </CampoGobernado>
            <CampoGobernado clave="tienda">
              <Campo etiqueta={conEmoji("tienda", "Destino")} id="campo-tienda">
                <CampoLista
                  id="campo-tienda"
                  nombre="tiendas"
                  etiqueta="destino"
                  inicial={compra?.tiendas ?? []}
                  todas={tiendas}
                  renderValor={(n) => <PastillaTienda nombre={n} />}
                  gestion={gestionTiendas}
                />
              </Campo>
            </CampoGobernado>
          </div>
          {/* Lo que Shen Zhen lee junto al pedido en su portal (se le traduce al chino). Solo en una compra de Shen Zhen. */}
          {compra && esDeChin(compra.proveedor) && (
            <Campo etiqueta={conEmoji("notaProveedor", "Nota para Shen Zhen")} id="campo-nota-proveedor">
              <textarea id="campo-nota-proveedor" name="nota_proveedor" rows={2} maxLength={600} defaultValue={compra.notaProveedor ?? ""} placeholder="Ej: Por favor cotizar 500 units y confirmar" className={`${fieldClass} resize-y`} />
            </Campo>
          )}
        </Seccion>

        <Seccion icono={GastoIcon} titulo="Cantidad y pagos">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {/* Con productos vinculados, la cantidad y el monto salen de ellos (bloque «Productos»): no se escriben aquí. */}
            {(compra && compra.productos > 0) || conProductos ? (
              <>
                <Campo etiqueta={conEmoji("qtyTotal", "Cantidad total")} id="campo-qty">
                  <input id="campo-qty" type="text" readOnly value="Se calcula de los productos" className={`${fieldClass} bg-muted text-muted-foreground`} />
                </Campo>
                <CampoGobernado clave="monto">
                  <Campo etiqueta={conEmoji("montoTotal", "Monto Total")} id="campo-monto-total">
                    <input id="campo-monto-total" type="text" readOnly value="Se calcula de los productos" className={`${fieldClass} bg-muted text-muted-foreground`} />
                  </Campo>
                </CampoGobernado>
              </>
            ) : (
              <>
                <Campo etiqueta={conEmoji("qtyTotal", "Cantidad total")} id="campo-qty">
                  <input id="campo-qty" type="number" step="1" min="0" name="qty_total" defaultValue={compra?.qtyTotal ?? ""} className={`${fieldClass} tabular-nums`} />
                </Campo>
                <CampoGobernado clave="monto">
                  <Campo etiqueta={conEmoji("montoTotal", "Monto Total")} id="campo-monto-total">
                    <input id="campo-monto-total" type="number" step="0.01" min="0" name="monto_total" defaultValue={compra?.montoTotal ?? ""} className={`${fieldClass} tabular-nums`} />
                  </Campo>
                </CampoGobernado>
              </>
            )}
            <CampoGobernado clave="pago1">
              <Campo etiqueta={conEmoji("primerPago", "Primer Pago")} id="campo-primer-pago">
                <input id="campo-primer-pago" type="number" step="0.01" min="0" name="primer_pago" defaultValue={compra?.primerPago ?? ""} className={`${fieldClass} tabular-nums`} />
              </Campo>
            </CampoGobernado>
            {/* Quién cubre cada pago (5 dic 2026): Finanzas PA, MX o CR (9 dic 2026): a esa persona le sale en Compras › Pagos asignados. */}
            <CampoGobernado clave="pago1">
              <Campo etiqueta={conEmoji("pago1Quien", "Quién paga el 1.er pago")} id="campo-pago1-quien">
                <SelectorDeLista id="campo-pago1-quien" nombre="pago1_quien" opciones={quienes} vacio="Sin asignar" valor={compra?.pago1Quien ?? ""} />
              </Campo>
            </CampoGobernado>
            <CampoGobernado clave="pago2">
              <Campo etiqueta={conEmoji("segundoPago", "Segundo Pago")} id="campo-segundo-pago">
                <input id="campo-segundo-pago" type="number" step="0.01" min="0" name="segundo_pago" defaultValue={compra?.segundoPago ?? ""} className={`${fieldClass} tabular-nums`} />
              </Campo>
            </CampoGobernado>
            <CampoGobernado clave="pago2">
              <Campo etiqueta={conEmoji("pago2Quien", "Quién paga el 2.º pago")} id="campo-pago2-quien">
                <SelectorDeLista id="campo-pago2-quien" nombre="pago2_quien" opciones={quienes} vacio="Sin asignar" valor={compra?.pago2Quien ?? ""} />
              </Campo>
            </CampoGobernado>
            <CampoGobernado clave="pagado">
              <Campo etiqueta={conEmoji("pagadoAProveedor", "Pagado a Proveedor")} id="campo-pagado-proveedor">
                <input id="campo-pagado-proveedor" type="number" step="0.01" min="0" name="pagado_a_proveedor" defaultValue={compra?.pagadoAProveedor ?? ""} className={`${fieldClass} tabular-nums`} />
              </Campo>
            </CampoGobernado>
          </div>
          <div className="flex flex-wrap gap-4 pt-1">
            <Casilla id="factura" texto={conEmoji("factura", "Factura")} defaultChecked={compra?.factura} />
            <Casilla id="financiamiento" texto={conEmoji("financiamiento", "Financiamiento")} defaultChecked={compra?.financiamiento} />
          </div>
        </Seccion>

        <Seccion icono={CalendarioIcon} titulo="Fechas">
          <EstimacionEnvio fechaEnvio={compra?.fechaEnvio ?? null}>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <CampoGobernado clave="limite">
                <Campo etiqueta={conEmoji("fechaLimite", "Fecha límite")} id="campo-fecha-limite">
                  <input id="campo-fecha-limite" type="date" name="fecha_limite" defaultValue={compra?.fechaLimite ?? ""} className={fieldClass} />
                  <PrediccionFechaLimite fechaLimite={compra?.fechaLimite ?? null} />
                </Campo>
              </CampoGobernado>
              <Campo etiqueta={conEmoji("fechaLlegadaPuerto", "Fecha llegada a puerto")} id="campo-fecha-llegada-puerto">
                <input id="campo-fecha-llegada-puerto" type="date" name="fecha_llegada_puerto" defaultValue={compra?.fechaLlegadaPuerto ?? ""} className={fieldClass} />
              </Campo>
              <Campo etiqueta={conEmoji("fechaLlegada", "Fecha de llegada")} id="campo-fecha-llegada">
                <input id="campo-fecha-llegada" type="date" name="fecha_llegada" defaultValue={compra?.fechaLlegada ?? ""} className={fieldClass} />
                {compra?.recepcionadoEl && <RecepcionDespacho dia={compra.recepcionadoEl} />}
              </Campo>
              <CampoGobernado clave="pago1">
                <Campo etiqueta={conEmoji("fechaPago1", "Fecha de Pago (1)")} id="campo-fecha-pago-1">
                  <input id="campo-fecha-pago-1" type="date" name="fecha_pago_1" defaultValue={compra?.fechaPago1 ?? ""} className={fieldClass} />
                </Campo>
              </CampoGobernado>
              <CampoGobernado clave="pago2">
                <Campo etiqueta={conEmoji("fechaPago2", "Fecha de Pago (2)")} id="campo-fecha-pago-2">
                  <input id="campo-fecha-pago-2" type="date" name="fecha_pago_2" defaultValue={compra?.fechaPago2 ?? ""} className={fieldClass} />
                </Campo>
              </CampoGobernado>
              <Campo etiqueta={conEmoji("fechaEnvio", "Fecha de Envío")} id="campo-fecha-envio">
                <input id="campo-fecha-envio" type="date" name="fecha_envio" defaultValue={compra?.fechaEnvio ?? ""} className={fieldClass} />
              </Campo>
              <PlanificacionAutomatica planificacion={compra?.planificacion ?? null} fechaEnvio={compra?.fechaEnvio ?? null} />
            </div>
          </EstimacionEnvio>
        </Seccion>

        {comentarios}
      </div>

      {!botonesArriba && (
        <div className="sticky bottom-0 mt-auto flex flex-col gap-2 border-t border-border bg-card p-4">
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <BotonCrear
            puede={completo && !subiendoFoto}
            enviando={pending}
            etiqueta={editando ? "Guardar cambios" : "Crear compra"}
            etiquetaEnviando="Guardando..."
            alPulsarSinCompletar={señalarFaltante}
          />
        </div>
      )}
    </form>
  );
}

/** Un dato de la compra que se elige de una lista (el proveedor, el agente de envío). Una compra vieja con otro valor lo sigue
 * mostrando como opción, para que guardar la ficha no lo borre. */
function SelectorDeLista({ id, nombre, opciones, vacio, valor }: { id: string; nombre: string; opciones: readonly { valor: string; etiqueta: string }[]; vacio: string; valor: string }) {
  const fuera = valor && !opciones.some((p) => p.valor === valor) ? valor : null;
  return (
    <select id={id} name={nombre} defaultValue={valor} className={fieldClass}>
      <option value="">{vacio}</option>
      {opciones.map((p) => (
        <option key={p.valor} value={p.valor}>
          {p.etiqueta}
        </option>
      ))}
      {fuera && <option value={fuera}>{fuera}</option>}
    </select>
  );
}
