"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Campo } from "@/components/ui/campo-ficha";
import { fieldClass } from "@/components/ui/field";
import { FichaCrear } from "@/components/ui/ficha-crear";
import { Seccion } from "@/components/ui/seccion-ficha";
import { CalendarioIcon, CatalogoIcon, ProductoIcon } from "@/lib/nav-icons";
import { svgCodigoBarras } from "@/lib/wms/codigo-barras";
import { crearProducto, prepararSubidaFotoNuevoProducto, reservarCodigoBarrasInterno, revisarSku, sugerirSkuLibre, subirFotoNuevoProductoDesdeUrl } from "./actions";
import { imprimirEtiqueta } from "./codigo-barras-producto";
import { ComboBuilder } from "./combo-builder";
import type { OpcionSkuMaestro } from "@/components/ui/selector-sku-maestro";
import { CamposVariantes, type VariantesArmadas } from "./variantes-producto";
import { CampoFoto } from "@/components/ui/campo-foto";
import { ENVIO_VACIO, EnvioProductoBloque } from "./envio-producto";
import { EnvioIcon } from "@/lib/nav-icons";
import { claseTono, type Tone } from "@/components/ui/badge";
import { TONO_CLASE } from "./def-producto";
import { DIAS_AVISO_PREDETERMINADO, VENCIMIENTO_ACTIVABLE } from "@/lib/wms/vencimiento";
import { avisosNombreProducto, formatearNombreProducto } from "@/lib/producto/nombre-producto";
import { AvisoDuplicados } from "./aviso-duplicados";
import { CategoriaNuevoProducto } from "./categoria-nuevo-producto";

/**
 * «Agregar» de Producto: la ficha para crear un producto. El estado (Activo o Test) dice si ya se compra o se está probando;
 * el tipo (Simple o Compuesto) decide si aparece el bloque de componentes (con el mapa de cómo se arma). Los dos se eligen con
 * botones de opción, como la vía de envío de una compra. El SKU se sugiere solo mientras se escribe el nombre. El SKU es obligatorio: con él una venta de Dropi
 * o de una tienda de Shopify encuentra el producto para descontar el inventario.
 */
/** El compuesto con que se abre la ficha desde otra página (un pack de Dropi: N × el producto simple). */
export interface CompuestoInicial {
  componenteId: string;
  cantidad: number;
}

export function CrearProductoPanel({
  opcionesSimples,
  abrirConNuevo,
  compuestoInicial,
  action = crearProducto,
  mensajeExito = "Producto creado",
  ocultos,
  boton,
  incrustada,
  alGuardar,
  alCambiarEnviando,
  nombreInicial,
  codigoInicial,
  fotoInicial,
  comoCompuesto,
  componentesSugeridos,
  sinVariantes,
  reglaNombre,
}: {
  opcionesSimples: OpcionSkuMaestro[];
  /** Se abre sola con `?nuevo=1` en la dirección. */
  abrirConNuevo?: boolean;
  /** Se abre ya como compuesto, con este componente (con `abrirConNuevo`, solo la primera vez: después «Agregar» abre en blanco). */
  compuestoInicial?: CompuestoInicial | null;
  /** Otra acción que crea el producto y hace algo más (Test productos lo agrega además a su lista). */
  action?: (formData: FormData) => Promise<{ error?: string } | void>;
  mensajeExito?: string;
  ocultos?: Record<string, string>;
  /** Otro botón que abre la ficha en vez de «Agregar». */
  boton?: (abrir: () => void) => ReactNode;
  /** Solo el formulario, dentro de otra ventana (la pestaña «Nuevo producto» de Agregar en Test productos). */
  incrustada?: boolean;
  /** Además de lo propio, al crearse sin error (cerrar la ventana que la contiene). */
  alGuardar?: () => void;
  alCambiarEnviando?: (enviando: boolean) => void;
  /** Gestión de IDs Dropi: el producto de una publicación (su nombre, su SKU y su foto) para que no haya que volver a escribirlos. */
  nombreInicial?: string;
  codigoInicial?: string;
  /** La foto de la publicación (en `wms-productos/publicaciones/…`): al crear el producto se COPIA a su carpeta. */
  fotoInicial?: string | null;
  /** Se abre ya como compuesto (un pack o combo) aunque todavía no haya un componente elegido. */
  comoCompuesto?: boolean;
  /** Los componentes que se sugieren por el nombre de la publicación (el simple de cada parte del combo): la ficha avisa que se revisen. */
  componentesSugeridos?: CompuestoInicial[];
  /** Sin el bloque de variantes (quien crea desde Gestión de IDs Dropi no tiene los permisos de Producto para ellas). */
  sinVariantes?: boolean;
  /** Test productos: el nombre sigue la regla de nombres (Nombre + Marca + Contenido, Tipo Título, sin tildes, Cap/sg/gr/ml). */
  reglaNombre?: boolean;
}) {
  const [tipo, setTipo] = useState("simple");
  const combo = tipo === "combo";
  // El compuesto de la dirección se usa al abrir la primera vez; después «Agregar» abre la ficha en blanco como siempre.
  const [componenteInicial, setComponenteInicial] = useState<CompuestoInicial[]>([]);
  const [sugeridos, setSugeridos] = useState(false);
  const compuestoUsado = useRef(false);
  // El código de barras (decisión de Hernán, 8 oct 2026): lo normal es que el producto venga sin código, así que viene marcado
  // «Interno» (también en un compuesto); si trae el del fabricante, se elige y se escribe.
  const [origenBarras, setOrigenBarras] = useState<"interno" | "fabricante" | "ninguno" | null>(null);
  const barras = origenBarras ?? "interno";
  // El código interno que tendrá: se separa al elegir «Interno» para verlo (número y etiqueta) antes de crear.
  const [interno, setInterno] = useState<string | null>(null);
  const [pidiendo, setPidiendo] = useState(false);
  async function pedirInterno() {
    if (interno || pidiendo) return;
    setPidiendo(true);
    const r = await reservarCodigoBarrasInterno().catch(() => ({ codigo: undefined }));
    setPidiendo(false);
    if (r.codigo) setInterno(r.codigo);
  }
  const svgInterno = interno ? svgCodigoBarras(interno, { modulo: 2, alto: 56 }) : null;
  // El nombre y el SKU se siguen para sugerir los de las variantes.
  const [nombre, setNombre] = useState("");
  const [codigo, setCodigo] = useState("");
  // Si el SKU escrito ya lo tiene otro producto (se revisa al salir del campo; el servidor lo vuelve a revisar al crear).
  const [skuOcupado, setSkuOcupado] = useState<string | null>(null);
  // Si la persona escribió el SKU a mano: entonces el sistema ya no lo cambia por su sugerencia.
  const [skuTocado, setSkuTocado] = useState(false);
  // Un compuesto sugiere PACK (2 unidades de un producto), PACKS (3 o más) o COMBO (productos distintos, con el SKU de cada uno unido por «+»); `esCombo` se pasa cuando el tipo cambia en el mismo momento.
  // Con los productos ya elegidos (`comps`) el SKU sale de ellos; sin ellos, del nombre.
  const [armado, setArmado] = useState<{ id: string; cantidad: number }[]>([]);
  async function sugerir(desde: string, esCombo: boolean = combo, comps: { id: string; cantidad: number }[] = armado) {
    if (!desde.trim() && !(esCombo && comps.length > 0)) return;
    const { codigo: sugerido } = await sugerirSkuLibre(desde, esCombo, esCombo ? comps : []);
    if (sugerido) {
      setCodigo(sugerido);
      setSkuOcupado(null);
    }
  }
  // Mientras se escribe el nombre, el SKU se sugiere solo (si no se escribió a mano), un momento después de dejar de teclear.
  const espera = useRef<ReturnType<typeof setTimeout> | null>(null);
  function alEscribirNombre(valor: string) {
    setNombre(valor);
    if (skuTocado) return;
    if (espera.current) clearTimeout(espera.current);
    espera.current = setTimeout(() => void sugerir(valor), 450);
  }
  const [subiendoFoto, setSubiendoFoto] = useState(false);
  // La foto subida, para el aviso de posible duplicado.
  const [foto, setFoto] = useState<string | null>(null);
  // Los productos elegidos como componentes: uno solo = un pack (toma la foto del original); varios distintos = foto nueva.
  const [elegidos, setElegidos] = useState<string[]>([]);
  const variosDistintos = combo && elegidos.length >= 2;
  // Al elegir los productos del compuesto (o cambiar su cantidad) el SKU se sugiere de nuevo, si nadie lo escribió a mano.
  const claveArmado = armado.map((a) => `${a.id}:${a.cantidad}`).join(",");
  useEffect(() => {
    if (!combo || skuTocado || armado.length === 0) return;
    const t = setTimeout(() => void sugerir(nombre, true, armado), 350);
    return () => clearTimeout(t);
    // Solo cuando cambia lo elegido o su cantidad.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claveArmado]);
  // Se vuelve a armar vacío al abrir la ficha otra vez.
  const [vueltaEnvio, setVueltaEnvio] = useState(0);
  const [conVariantes, setConVariantes] = useState(false);
  const [armadas, setArmadas] = useState<VariantesArmadas>({ opciones: [], variantes: [] });
  // Un compuesto sin productos simples no se puede armar: el botón lleva a ese aviso.
  const sinComponentes = combo && opcionesSimples.length === 0;

  return (
    <FichaCrear
      titulo="Nuevo producto"
      etiquetaCrear="Crear producto"
      action={action}
      mensajeExito={mensajeExito}
      ocultos={ocultos}
      boton={boton}
      abrirConNuevo={abrirConNuevo}
      alAbrir={() => {
        const unico =
          compuestoInicial && !(abrirConNuevo && compuestoUsado.current) && opcionesSimples.some((o) => o.id === compuestoInicial.componenteId) ? compuestoInicial : null;
        compuestoUsado.current = true;
        const delNombre = unico ? [] : (componentesSugeridos ?? []).filter((c) => opcionesSimples.some((o) => o.id === c.componenteId));
        const iniciales = unico ? [unico] : delNombre;
        setComponenteInicial(iniciales);
        setSugeridos(delNombre.length > 0);
        setTipo(iniciales.length || comoCompuesto ? "combo" : "simple");
        setNombre(nombreInicial ?? "");
        setFoto(fotoInicial ?? null);
        setCodigo(codigoInicial ?? "");
        setSkuTocado(!!codigoInicial);
        // Con nombre pero sin SKU, se sugiere el SKU como al escribir el nombre.
        if (nombreInicial && !codigoInicial) void sugerir(nombreInicial, iniciales.length > 0 || !!comoCompuesto);
        setConVariantes(false);
        setOrigenBarras(null);
        setVueltaEnvio((v) => v + 1);
        // El interno se separa al abrir (y se conserva hasta crear el producto: abrir y cerrar no gasta otro número).
        void pedirInterno();
      }}
      alGuardar={() => {
        setInterno(null);
        alGuardar?.();
      }}
      incrustada={incrustada}
      alCambiarEnviando={alCambiarEnviando}
      puedeExtra={!sinComponentes && !subiendoFoto}
      alPulsarSinCompletar={() => document.getElementById("campo-componentes")?.scrollIntoView({ block: "center" })}
    >
      {({ faltante, invalido }) => (
        <>
          <Seccion icono={CatalogoIcon} titulo="Producto">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Opciones
                titulo="Estado"
                nombre="clase"
                inicial="test"
                opciones={[
                  { valor: "fisico", etiqueta: "Activo", detalle: "se compra", tono: TONO_CLASE.fisico },
                  { valor: "test", etiqueta: "Test", detalle: "se está probando", tono: TONO_CLASE.test },
                ]}
              />
              <Opciones
                titulo="Tipo"
                nombre="tipo"
                valor={tipo}
                alCambiar={(v) => {
                  setTipo(v);
                  // Al pasar de Simple a Compuesto (o al revés) el SKU sugerido cambia con él, si nadie lo escribió a mano.
                  if (!skuTocado && nombre.trim()) void sugerir(nombre, v === "combo");
                }}
                opciones={[
                  { valor: "simple", etiqueta: "Simple", detalle: "un solo producto" },
                  { valor: "combo", etiqueta: "Compuesto", detalle: "lleva otros productos" },
                ]}
              />
            </div>
            {/* La foto, como en la ficha: subirla, arrastrarla (del escritorio o de internet) o pegarla con Ctrl+V. */}
            <CampoFoto
              nombreCampo="foto_url"
              etiqueta="Foto del producto"
              valorInicial={fotoInicial ?? null}
              alCambiarSubiendo={setSubiendoFoto}
              prepararSubida={prepararSubidaFotoNuevoProducto}
              subirDesdeUrl={subirFotoNuevoProductoDesdeUrl}
              soltarEnTodo
              alCambiar={setFoto}
            />
            {/* Un compuesto de productos distintos no tiene una foto que heredar: se sube la suya. */}
            {variosDistintos && !foto && (
              <p role="status" className="m-0 flex items-center gap-2 text-sm text-muted-foreground">
                <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-warning" />
                Son productos distintos: sube una foto nueva para el compuesto.
              </p>
            )}
            <Campo etiqueta="Nombre" id="campo-nombre-producto" obligatorio faltante={faltante}>
              <input
                id="campo-nombre-producto"
                type="text"
                name="nombre"
                required
                data-enfocar
                autoComplete="off"
                maxLength={200}
                value={nombre}
                onChange={(e) => alEscribirNombre(e.target.value)}
                onBlur={reglaNombre ? () => setNombre((n) => formatearNombreProducto(n) || n) : undefined}
                aria-invalid={invalido("campo-nombre-producto")}
                aria-describedby={reglaNombre ? "regla-nombre-producto" : undefined}
                placeholder={reglaNombre ? "Ej: Magnesium Complex Toplux 60 Cap" : combo ? "Ej: Kit de limpieza facial" : "Ej: Crema hidratante 50 ml"}
                className={`${fieldClass} w-full`}
              />
              {reglaNombre && <ReglaNombre nombre={nombre} />}
            </Campo>
            <AvisoDuplicados nombre={nombre} foto={foto} />
            <CategoriaNuevoProducto key={`categoria-${vueltaEnvio}`} nombre={nombre} foto={foto} />
            <Campo etiqueta="SKU" id="campo-codigo-producto" obligatorio faltante={faltante}>
              <input
                id="campo-codigo-producto"
                type="text"
                name="codigo"
                required
                autoComplete="off"
                maxLength={60}
                value={codigo}
                onChange={(e) => {
                  setCodigo(e.target.value.replace(/\s/g, ""));
                  setSkuTocado(true);
                  setSkuOcupado(null);
                }}
                onBlur={(e) => {
                  const valor = e.target.value.trim();
                  if (valor) void revisarSku(valor).then((r) => setSkuOcupado(r.error ?? null));
                }}
                aria-invalid={invalido("campo-codigo-producto") || !!skuOcupado}
                aria-describedby={skuOcupado ? "sku-ocupado" : undefined}
                placeholder={combo ? "Ej: KIT-LIMPIEZA-01" : "Ej: CREMA-50"}
                className={`${fieldClass} w-full`}
              />
              {skuOcupado && (
                <p id="sku-ocupado" role="alert" className="mt-1 text-xs text-destructive">
                  {skuOcupado}
                </p>
              )}
              {nombre.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    setSkuTocado(false);
                    void sugerir(nombre, combo);
                  }}
                  className="mt-1 rounded text-xs font-medium text-primario hover:underline"
                >
                  Sugerir SKU con el nombre
                </button>
              )}
            </Campo>
            <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
              <legend className="mb-1 text-xs font-medium text-muted-foreground">Código de barras</legend>
              {(
                [
                  { valor: "interno", etiqueta: "Interno (lo genera el sistema)" },
                  { valor: "fabricante", etiqueta: "Del fabricante" },
                  { valor: "ninguno", etiqueta: "Sin código de barras" },
                ] as const
              ).map((o) => (
                <label key={o.valor} className="flex cursor-pointer items-center gap-2 text-sm">
                  <input type="radio" name="barras_origen" value={o.valor} checked={barras === o.valor} onChange={() => {
                      setOrigenBarras(o.valor);
                      if (o.valor === "interno") void pedirInterno();
                    }} className="h-4 w-4 accent-[var(--foreground)]" />
                  {o.etiqueta}
                </label>
              ))}
            </fieldset>
            {barras === "interno" && (
              <div className="flex flex-col gap-2">
                <input type="hidden" name="codigo_barras_interno" value={interno ?? ""} />
                {svgInterno ? (
                  <>
                    <p className="m-0 text-sm">
                      Código: <span className="font-mono font-medium tracking-wide">{interno}</span>
                    </p>
                    {/* El SVG lo arma `svgCodigoBarras` solo con los números del código interno: no lleva texto de ninguna persona. */}
                    <div className="w-fit max-w-full overflow-x-auto rounded-md border border-border bg-white p-2" dangerouslySetInnerHTML={{ __html: svgInterno }} />
                    <button
                      type="button"
                      onClick={() => imprimirEtiqueta(svgInterno, nombre || "Producto nuevo", codigo || "—")}
                      className="w-fit rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium hover:bg-accent"
                    >
                      Imprimir etiqueta
                    </button>
                  </>
                ) : (
                  <p className="m-0 text-xs text-muted-foreground">{pidiendo ? "Generando el código…" : "El código se genera al crear el producto."}</p>
                )}
              </div>
            )}
            {barras === "fabricante" && (
              <Campo etiqueta="Código de barras del fabricante" id="campo-barras-producto" obligatorio faltante={faltante}>
                <input
                  id="campo-barras-producto"
                  type="text"
                  name="codigo_barras"
                  required
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={20}
                  aria-invalid={invalido("campo-barras-producto")}
                  placeholder="Ej: 4006381333931"
                  className={`${fieldClass} w-full`}
                />
              </Campo>
            )}
          </Seccion>

          {/* El mismo bloque «Envío» de la ficha del producto; viaja con «Crear producto». */}
          <Seccion icono={EnvioIcon} titulo="Envío">
            <EnvioProductoBloque key={vueltaEnvio} id="nuevo" envio={ENVIO_VACIO} puedeEscribir enFormulario />
          </Seccion>

          {!combo && VENCIMIENTO_ACTIVABLE && (
            <Seccion icono={CalendarioIcon} titulo="Vencimiento">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="maneja_vencimiento" value="1" className="h-4 w-4" />
                Tiene fecha de vencimiento (se controla por lote)
              </label>
              <Campo etiqueta={`Avisar con cuántos días de anticipación (opcional, ${DIAS_AVISO_PREDETERMINADO} por defecto)`} id="campo-aviso-producto">
                <input id="campo-aviso-producto" type="number" name="dias_aviso_vencimiento" min="1" max="3650" step="1" inputMode="numeric" placeholder="Ej: 120" className={`${fieldClass} w-full`} />
              </Campo>
            </Seccion>
          )}

          {!combo && !sinVariantes && (
            <Seccion icono={ProductoIcon} titulo="Variantes">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={conVariantes} onChange={(e) => setConVariantes(e.target.checked)} className="h-4 w-4" />
                Tiene variantes (colores, tallas u otras opciones; cada una lleva su propio stock)
              </label>
              {conVariantes && (
                <>
                  <CamposVariantes codigoBase={codigo} nombreBase={nombre} alCambiar={setArmadas} />
                  <input type="hidden" name="variantes" value={armadas.variantes.length ? JSON.stringify(armadas) : ""} />
                </>
              )}
            </Seccion>
          )}

          {combo && (
            <Seccion icono={ProductoIcon} titulo="Componentes">
              {opcionesSimples.length > 0 ? (
                <div id="campo-componentes">
                  {sugeridos && (
                    <p role="status" className="m-0 mb-2 flex items-center gap-2 text-sm text-muted-foreground">
                      <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-warning" />
                      Sugeridos por el nombre: revisa que sean los productos y las cantidades correctos.
                    </p>
                  )}
                  <ComboBuilder opciones={opcionesSimples} nombreProducto={nombre} inicial={componenteInicial} alCambiar={setElegidos} alCambiarArmado={setArmado} />
                </div>
              ) : (
                <p id="campo-componentes" role="alert" className="py-1 text-xs text-destructive">
                  Todavía no hay productos simples. Crea al menos uno para armar un compuesto.
                </p>
              )}
            </Seccion>
          )}
        </>
      )}
    </FichaCrear>
  );
}

/**
 * La regla de nombres debajo del campo (Test productos): la estructura, cómo quedará el nombre al salir del campo (y al
 * guardar, que el servidor la vuelve a aplicar) y lo que falta y el sistema no puede completar solo (no impide guardar).
 */
function ReglaNombre({ nombre }: { nombre: string }) {
  const formateado = formatearNombreProducto(nombre);
  const avisos = avisosNombreProducto(formateado);
  return (
    <div id="regla-nombre-producto" className="mt-1.5 space-y-0.5 text-xs text-muted-foreground">
      <p className="m-0">
        Nombre + Marca + Contenido, en Tipo Título y sin tildes; Cap, sg, gr y ml abreviados. Ej: Magnesium Complex Toplux 60 Cap
      </p>
      {formateado && formateado !== nombre.replace(/\s+/g, " ").trim() && (
        <p className="m-0">
          Quedará: <span className="font-medium text-foreground">{formateado}</span>
        </p>
      )}
      {avisos.map((a) => (
        <p key={a} role="status" className="m-0 flex items-center gap-1.5">
          <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-warning" />
          {a}
        </p>
      ))}
    </div>
  );
}

/** Un grupo de botones de opción (Estado, Tipo), como la vía de envío de una compra: cada opción con su nombre y su detalle. */
function Opciones({
  titulo,
  nombre,
  opciones,
  inicial,
  valor,
  alCambiar,
}: {
  titulo: string;
  nombre: string;
  /** Con `tono`, la etiqueta se pinta como la insignia de ese estado (Activo verde, Test azul). */
  opciones: { valor: string; etiqueta: string; detalle: string; tono?: Tone }[];
  inicial?: string;
  valor?: string;
  alCambiar?: (v: string) => void;
}) {
  return (
    <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
      <legend className="mb-1.5 text-xs font-medium text-muted-foreground">
        {titulo}
        <span aria-hidden="true" className="text-destructive">
          {" "}
          *
        </span>
      </legend>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {opciones.map((o) => (
          <label key={o.valor} className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="radio"
              name={nombre}
              value={o.valor}
              required
              {...(alCambiar ? { checked: valor === o.valor, onChange: () => alCambiar(o.valor) } : { defaultChecked: inicial === o.valor })}
              className="h-4 w-4 accent-[var(--foreground)]"
            />
            <span>
              {o.tono ? <span className={`rounded-[5px] px-2 py-0.5 text-xs font-medium ${claseTono(o.tono)}`}>{o.etiqueta}</span> : o.etiqueta}{" "}
              <span className="text-xs text-muted-foreground">({o.detalle})</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
