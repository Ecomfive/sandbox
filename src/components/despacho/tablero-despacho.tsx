"use client";

import { formatoFecha } from "@/lib/dia-panama";
import { leerDelServidor } from "@/lib/lecturas/leer";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition, type DragEvent } from "react";
import { anilloFoco, fieldClass } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { archivarFila, cambiarCelda, cambiarCeldaMasivo, comentarFila, crearFila, detalleFila, moverFila, restaurarFila, subirComprobante, type DetalleFila } from "@/app/(app)/despacho-ciudad/actions";
import { colorDe, diaTexto, ESTADOS_ELEGIBLES, etiquetasDe, nombreEstado, GRUPOS_DEVOLUCION, grupoPorAsesores, sumasGrupo, textoSobre, type Columna } from "@/lib/despacho/etiquetas";
import type { Clase, FilaTablero } from "@/lib/despacho/datos";
import { compararDevoluciones, esOrdenDevoluciones, ORDEN_INICIAL, ORDENES_DEVOLUCION, type OrdenDevoluciones } from "@/lib/despacho/orden-llegada";
import { FechaHora } from "@/components/ui/fecha-hora";
import { FichaPedido } from "@/app/(app)/tienda-pedidos/ficha-pedido";
import { BotonSinResponder, LogoConCuenta, usePendientesWhatsapp } from "@/app/(app)/tienda-pedidos/whatsapp-pendientes";
import { pendientesPorPedido } from "@/lib/tienda/chat-tienda";
import { VisorArchivos } from "./visor-archivos";
import { MenuDesplegable, TituloGrupoMenu, claseOpcionMenu } from "@/components/ui/menu-desplegable";
import { AgruparIcon, BuscarIcon, FiltroIcon, PersonaIcon } from "@/lib/nav-icons";
import { useListasEspacio } from "@/components/espacio-contexto";
import { AsignacionDelivery } from "./asignacion-delivery";
import { AgregarPedidoManual } from "./agregar-pedido-manual";
import { CabeceraDia } from "./cabecera-dia";
import { PaquetesPorRecibir } from "./paquetes-por-recibir";
import { CambiarEstado } from "./cambiar-estado";
import { resumenRepartidor } from "@/lib/despacho/asignacion";
import { paraResumen } from "@/lib/despacho/practica";

type Agrupar = "dia" | "courier" | "tienda";
type CampoNumero = "por_cobrar" | "cobrado" | "coste_envio";
type CampoTexto = "numero" | "comentario" | "obs_asesores";

const VALOR_ETIQUETA: Record<Columna, keyof FilaTablero> = {
  tienda: "tienda",
  courier: "courier",
  estado: "estado",
  edo_pago: "edoPago",
  forma_pago: "formaPago",
  turno: "turno",
  estado_asesores: "estadoAsesores",
};
const VALOR_NUMERO: Record<CampoNumero, keyof FilaTablero> = { por_cobrar: "porCobrar", cobrado: "cobrado", coste_envio: "costeEnvio" };
const VALOR_TEXTO: Record<CampoTexto, keyof FilaTablero> = { numero: "numero", comentario: "comentario", obs_asesores: "obsAsesores" };

const plata = (n: number) => `$${n.toLocaleString("es-PA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const normal = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
/** Los viajes que se hacen después de la entrega original (en Monday van en «Forma de pago»): cada uno es otro pago al mensajero. */
const TIPOS_VIAJE = ["CAMBIO", "RETIRO", "COMPLEMENTO"];
/** La vista de los pedidos del día que no tienen repartidor (en la vista por repartidor). */
const SIN_REPARTIDOR = "Sin repartidor";
// La barra como la de Monday (24 nov 2026, pedido de despacho: «tantos botones pierden a la gente nueva»): Buscar, Repartidor, Filtrar y Agrupar, cada uno
// con su menú; lo que se está filtrando sale abajo en etiquetas que se quitan con ✕.
const ESTADOS_FILTRO = [
  ["ENTREGADO", "Entregados"],
  ["FALLIDO", "Fallidos"],
  ["RECOLECTADO", "Recolectados"],
  ["POSPUESTO", "Por devolver a bodega"],
  ["DESINTEGRADO", "Desintegrados"],
  ["SIN", "Sin estado"],
] as const;
const CAMBIOS_FILTRO = [
  ["TODOS", "Cambios, retiros y complementos"],
  ["CAMBIO", "Cambios"],
  ["RETIRO", "Retiros"],
  ["COMPLEMENTO", "Complementos"],
] as const;
const AGRUPAR_OPCIONES = [
  ["dia", "Día"],
  ["courier", "Repartidor"],
  ["tienda", "Tienda"],
] as const;
const botonBarra = (activo: boolean) =>
  `inline-flex min-h-9 items-center gap-1.5 rounded-md border px-3 text-[13px] font-medium whitespace-nowrap ${activo ? "border-primario bg-primario-suave text-primario" : "border-border bg-card text-foreground-soft hover:bg-muted"}`;
const Marca = ({ activa, radio = false }: { activa: boolean; radio?: boolean }) => (
  <span aria-hidden="true" className={`flex h-4 w-4 shrink-0 items-center justify-center border text-[10px] font-bold ${radio ? "rounded-full" : "rounded"} ${activa ? "border-primario bg-primario text-white" : "border-border-control"}`}>
    {activa ? (radio ? "●" : "✓") : ""}
  </span>
);

const COLOR_DIA = ["#8a35c9", "#037f4c", "#007eb5", "#ff6d3b", "#9d50dd", "#fdab3d", "#df2f4a"];

const th = "sticky top-0 z-[1] border-b border-border bg-muted px-2 py-2 text-left text-[11px] font-semibold tracking-[0.04em] whitespace-nowrap text-muted-foreground uppercase";
const td = "relative h-[38px] border-r border-b border-border/60 bg-card p-0 whitespace-nowrap";

/**
 * El tablero de Envíos Delivery o de Devoluciones (15 nov 2026), con las funciones de Monday: vista por repartidor (o por tienda en devoluciones), grupos
 * que se abren y se cierran, etiquetas de colores que se cambian con un toque, celdas que se escriben, filas que se arrastran a otro día o grupo, sumas
 * al pie, búsqueda y filtros, y el panel de cada fila con sus actualizaciones, su actividad y el comprobante.
 */
export function TableroDespacho({
  clase,
  filas: iniciales,
  puedeEscribir: puedeArchivar,
  puedeEstadoAsesores = false,
  veChat = false,
  hoy,
  archivados = false,
  mostrarHoy = true,
  todasLasTiendas = true,
  tiendasChat = [],
  porRepartidor = false,
  dia = null,
}: {
  clase: Clase;
  filas: FilaTablero[];
  puedeEscribir: boolean;
  /** Permite editar solo la columna «Estado asesores» en devoluciones sin habilitar el resto del tablero. */
  puedeEstadoAsesores?: boolean;
  /** Si la persona puede ver la ficha completa y el chat del pedido (módulo `tienda-pedidos`). */
  veChat?: boolean;
  hoy: string;
  /** Si el grupo de hoy sale aunque esté vacío (no, cuando se mira un día o un rango del pasado para un cierre). */
  mostrarHoy?: boolean;
  /** La vista de archivados: nada se edita, solo se restaura desde el panel. */
  archivados?: boolean;
  /** Las tiendas (de `tiendas`) cuyos chats de WhatsApp se miran para decir quién respondió. */
  tiendasChat?: { id: string; nombre: string }[];
  /** Sin tiendas limitadas: la pestaña de Kenku sale siempre. Con tiendas limitadas solo salen las tiendas que la persona tiene en sus filas. */
  todasLasTiendas?: boolean;
  /** Un solo día (28 dic 2026, pedido de María José): se entra viendo los repartidores del día y se mira uno a la vez; el buscador busca en todos. */
  porRepartidor?: boolean;
  /** El día que se mira (para «Cargar pedidos» y «Agregar pedido»). */
  dia?: string | null;
}) {
  const listasEspacio = useListasEspacio();
  const etiquetas = useMemo(() => etiquetasDe(listasEspacio), [listasEspacio]);
  const puedeEscribir = puedeArchivar && !archivados;
  const puedeEditarAsesores = (puedeEscribir || puedeEstadoAsesores) && !archivados;
  const puedeSeleccionar = puedeEscribir || puedeEditarAsesores;
  const [fichaOrdenId, setFichaOrdenId] = useState<string | null>(null);
  // El último pedido visto en la ficha (11 dic 2026, las asesoras: «cuando me salgo se me pierde»): queda marcado en la lista y, al cerrar, a la vista.
  const [ultimaFicha, setUltimaFicha] = useState<string | null>(null);
  const abrirFicha = (id: string | null) => {
    setFichaOrdenId(id);
    if (id) setUltimaFicha(id);
  };
  useEffect(() => {
    if (fichaOrdenId || !ultimaFicha) return;
    document.querySelector(`tr[data-orden="${ultimaFicha}"]`)?.scrollIntoView({ block: "center", inline: "nearest" });
  }, [fichaOrdenId, ultimaFicha]);
  const [seleccionados, setSeleccionados] = useState<string[]>([]);
  const [menuMasivo, setMenuMasivo] = useState<"estado_asesores" | "estado" | "obs_asesores" | null>(null);
  const [obsMasiva, setObsMasiva] = useState("");
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [guardando, empezar] = useTransition();
  const [filas, setFilas] = useState(iniciales);
  // Cuando el servidor manda filas nuevas (tras guardar), reemplazan a las de pantalla.
  const [previas, setPrevias] = useState(iniciales);
  if (previas !== iniciales) {
    setPrevias(iniciales);
    setFilas(iniciales);
  }
  const esCiudad = clase === "ciudad";
  const [vistaElegida, setVista] = useState<string | null>(null);
  // Varios estados a la vez (24 nov 2026, pedido de Soporte para los cierres de pago a los mensajeros: «Entregados» y «Fallidos» juntos); vacío = todos.
  const [estados, setEstados] = useState<string[]>([]);
  const alternarEstado = (id: string) => setEstados((es) => (id === "" ? [] : es.includes(id) ? es.filter((x) => x !== id) : [...es, id]));
  const [tienda, setTienda] = useState("");
  const [tipo, setTipo] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [agrupar, setAgrupar] = useState<Agrupar>("dia");
  // Devoluciones (2 ene 2027): por orden de llegada o por número de pedido, en los dos sentidos; cada persona deja el suyo.
  const [orden, setOrden] = useState<OrdenDevoluciones>(ORDEN_INICIAL);
  useEffect(() => {
    let guardado: string | null = null;
    try {
      guardado = localStorage.getItem("despacho-devoluciones-orden-v1");
    } catch {
      guardado = null;
    }
    if (esOrdenDevoluciones(guardado)) queueMicrotask(() => setOrden(guardado as OrdenDevoluciones));
  }, []);
  const cambiarOrden = (nuevo: OrdenDevoluciones) => {
    setOrden(nuevo);
    try {
      localStorage.setItem("despacho-devoluciones-orden-v1", nuevo);
    } catch {
      // Sin almacenamiento: el orden vale en esta pantalla y no se recuerda.
    }
  };
  const [cerrados, setCerrados] = useState<Record<string, boolean>>({});
  // Cuántas filas se dibujan de cada grupo (21 dic 2026, velocidad: Devoluciones tiene ~3.900 y se dibujaban todas de entrada); las demás, al bajar.
  const [limites, setLimites] = useState<Record<string, number>>({});
  const [menu, setMenu] = useState<{ fila: FilaTablero; col: Columna; left: number; top?: number; bottom?: number; maxHeight: number } | null>(null);
  // Ficha B (29 dic 2026): Entregado, Fallido o Por devolver a bodega elegidos a mano en ciudad piden lo suyo y el porqué.
  const [cambioEstado, setCambioEstado] = useState<{ fila: FilaTablero; estado: "RECOLECTADO" | "ENTREGADO" | "FALLIDO" | "POSPUESTO"; porQue?: string } | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [arrastrando, setArrastrando] = useState<string | null>(null);
  // «Cargar pedidos» (la pistola, con el repartidor puesto) y «Agregar pedido» (a mano: primero el repartidor y el número; se guarda al confirmar).
  const [cargando, setCargando] = useState(false);
  const [agregando, setAgregando] = useState(false);

  useEffect(() => {
    if (!menu && !menuMasivo) return;
    const alTeclar = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenu(null);
        setMenuMasivo(null);
      }
    };
    window.addEventListener("keydown", alTeclar);
    return () => window.removeEventListener("keydown", alTeclar);
  }, [menu, menuMasivo]);

  /** Cambio en pantalla al instante; si el servidor no lo acepta, se avisa y se vuelve a leer. */
  const guardar = (itemId: string, local: Partial<FilaTablero>, accion: () => Promise<{ error?: string }>) => {
    setFilas((fs) => fs.map((f) => (f.itemId === itemId ? { ...f, ...local, editadoEn: new Date().toISOString() } : f)));
    setMenu(null);
    empezar(async () => {
      const r = await accion();
      if (r.error) mostrarToast(r.error, "destructive");
      router.refresh();
    });
  };
  const etiqueta = (f: FilaTablero, col: Columna, nombre: string) => {
    if (esCiudad && col === "estado" && nombre !== f.estado && (nombre === "ENTREGADO" || nombre === "FALLIDO" || nombre === "POSPUESTO")) {
      setMenu(null);
      setCambioEstado({ fila: f, estado: nombre });
      return;
    }
    const local: Partial<FilaTablero> = { [VALOR_ETIQUETA[col]]: nombre || null } as Partial<FilaTablero>;
    const mover = col === "estado_asesores" && !esCiudad ? grupoPorAsesores(nombre) : null;
    if (mover) local.grupo = mover;
    guardar(f.itemId, local, () => cambiarCelda(f.itemId, col, nombre));
  };

  // Como en Monday, lo que anotan los demás aparece solo: cada 20 s se vuelve a leer, salvo mientras alguien escribe en una celda, tiene una lista
  // abierta, arrastra una fila o se está guardando un cambio (para no borrarle lo que está haciendo). Con la pestaña oculta no se lee.
  const quieto = useRef(true);
  useEffect(() => {
    quieto.current = !menu && !arrastrando && !guardando;
  }, [menu, arrastrando, guardando]);
  // Velocidad (21 dic 2026): antes de recargar la página entera se pregunta si algo cambió (una consulta corta). Si no cambió nada, no se recarga; igual se recarga
  // cada 2 minutos por si acaso (un cambio que la firma no ve).
  useEffect(() => {
    if (archivados) return;
    let firma: string | null = null;
    let ultimaCarga = Date.now();
    const id = setInterval(async () => {
      const foco = document.activeElement;
      const escribiendo = foco instanceof HTMLInputElement || foco instanceof HTMLTextAreaElement || foco instanceof HTMLSelectElement;
      if (document.visibilityState !== "visible" || !quieto.current || escribiendo) return;
      const nueva = await leerDelServidor("firmaDespacho", clase).catch(() => null);
      const vieja = firma;
      firma = nueva;
      if (nueva !== null && vieja !== null && nueva === vieja && Date.now() - ultimaCarga < 120_000) return;
      if (nueva !== null && vieja === null && Date.now() - ultimaCarga < 20_000) return;
      ultimaCarga = Date.now();
      router.refresh();
    }, 20_000);
    return () => clearInterval(id);
  }, [router, archivados, clase]);

  const tiendas = useMemo(() => {
    const presentes = new Set(filas.map((f) => f.tienda).filter(Boolean) as string[]);
    return [...etiquetas.tienda.opciones.map((o) => o.nombre).filter((n) => presentes.has(n)), ...[...presentes].filter((p) => !etiquetas.tienda.opciones.some((o) => o.nombre === p))];
  }, [filas, etiquetas]);

  const vistas = useMemo(() => {
    if (!esCiudad) return etiquetas.tienda.opciones.map((o) => o.nombre).filter((t) => (todasLasTiendas && t === "KENKU") || filas.some((f) => f.tienda === t));
    const presentes = new Set(filas.map((f) => f.courier).filter(Boolean) as string[]);
    return ["TODOS", ...etiquetas.courier.opciones.map((o) => o.nombre).filter((n) => presentes.has(n)), ...[...presentes].filter((p) => !etiquetas.courier.opciones.some((o) => o.nombre === p))];
  }, [filas, esCiudad, todasLasTiendas, etiquetas]);
  // Lo que se mira: en devoluciones, Kenku si la persona ve todas las tiendas; con tiendas limitadas, la primera suya (nunca una tienda ajena).
  const vista = vistaElegida && (esCiudad || vistas.includes(vistaElegida)) ? vistaElegida : esCiudad ? "TODOS" : vistas.includes("KENKU") ? "KENKU" : (vistas[0] ?? (listasEspacio.principal ? "KENKU" : "TODAS"));

  // Quién respondió por WhatsApp (11 dic 2026, las asesoras revisaban pedido por pedido): los mismos chats sin responder de Pedidos de tienda, de las
  // tiendas que se miran, cada minuto y al cerrar una ficha.
  const idsChat = useMemo(() => {
    const buscada = esCiudad ? tienda : vista;
    return veChat && !archivados ? tiendasChat.filter((t) => !buscada || t.nombre.toUpperCase() === buscada).map((t) => t.id) : [];
  }, [veChat, archivados, tiendasChat, esCiudad, tienda, vista]);
  const whatsapp = usePendientesWhatsapp(idsChat, fichaOrdenId);
  const [soloRespondieron, setSoloRespondieron] = useState(false);
  const sinResponder = useMemo(() => pendientesPorPedido(filas.flatMap((f) => (f.ordenId ? [{ id: f.ordenId, cliente: null }] : [])), whatsapp.chats), [filas, whatsapp.chats]);
  const chatsDelTablero = useMemo(() => {
    const enVista = new Set(filas.filter((f) => (esCiudad ? vista === "TODOS" || f.courier === vista || (vista === SIN_REPARTIDOR && !f.courier) : f.tienda === vista)).map((f) => f.ordenId));
    return whatsapp.chats.filter((c) => c.pedidoIds?.some((id) => enVista.has(id)));
  }, [filas, esCiudad, vista, whatsapp.chats]);

  const visibles = useMemo(() => {
    const q = normal(busqueda.trim());
    return filas.filter(
      (f) =>
        (esCiudad ? vista === "TODOS" || f.courier === vista || (vista === SIN_REPARTIDOR && !f.courier) : f.tienda === vista) &&
        (!soloRespondieron || (!!f.ordenId && !!sinResponder[f.ordenId])) &&
        (!estados.length || estados.some((e) => (e === "SIN" ? !f.estado : f.estado === e))) &&
        (!tienda || f.tienda === tienda) &&
        (!tipo || (tipo === "TODOS" ? TIPOS_VIAJE.includes(f.formaPago ?? "") : f.formaPago === tipo)) &&
        (!q || normal(`${f.numero ?? ""} ${f.comentario ?? ""} ${f.obsAsesores ?? ""}`).includes(q)),
    );
  }, [filas, vista, estados, tienda, tipo, busqueda, esCiudad, soloRespondieron, sinResponder]);

  const grupos = useMemo(() => {
    const modo: Agrupar | "grupo" = esCiudad ? agrupar : "grupo";
    const claveDe = (f: FilaTablero) => (modo === "grupo" ? f.grupo : modo === "dia" ? (f.dia ?? "Sin día") : ((modo === "courier" ? f.courier : f.tienda) ?? "Sin asignar"));
    let claves: string[];
    if (modo === "grupo") claves = GRUPOS_DEVOLUCION.map((g) => g.nombre);
    else if (modo === "dia") claves = [...new Set([...(mostrarHoy ? [hoy] : []), ...visibles.map(claveDe)])].sort().reverse();
    else claves = [...new Set(visibles.map(claveDe))].sort();
    return claves.map((k, i) => {
      const lista = visibles
        .filter((f) => claveDe(f) === k)
        .sort(esCiudad ? (a, b) => a.posicion - b.posicion || (a.numero ?? "").localeCompare(b.numero ?? "") : (a, b) => compararDevoluciones(a, b, orden));
      const color =
        modo === "grupo" ? (GRUPOS_DEVOLUCION.find((g) => g.nombre === k)?.color ?? "#8a35c9") : modo === "dia" ? COLOR_DIA[i % COLOR_DIA.length] : (colorDe(modo, k) ?? "#9ca3af");
      return { clave: k, titulo: modo === "dia" ? `${diaTexto(k === "Sin día" ? null : k)}${k === hoy ? " · hoy" : ""}` : k, color, filas: lista, sumas: sumasGrupo(paraResumen(lista, esCiudad && modo !== "courier" && vista === "TODOS").filas) };
    });
  }, [visibles, agrupar, esCiudad, hoy, mostrarHoy, vista, orden]);

  const soltar = (destino: string) => (e: DragEvent) => {
    e.preventDefault();
    const id = arrastrando;
    setArrastrando(null);
    if (!id || !puedeEscribir) return;
    const f = filas.find((x) => x.itemId === id);
    if (!f) return;
    if (!esCiudad) return f.grupo !== destino && guardar(id, { grupo: destino }, () => moverFila(id, destino));
    if (agrupar === "dia") return f.dia !== destino && destino !== "Sin día" && guardar(id, { dia: destino }, () => moverFila(id, destino));
    if (destino !== "Sin asignar") etiqueta(f, agrupar, destino);
  };

  const agregar = () =>
    esCiudad ? setAgregando((v) => !v) : empezar(async () => {
      const r = await crearFila(clase, esCiudad ? hoy : GRUPOS_DEVOLUCION[0].nombre, { courier: esCiudad && vista !== "TODOS" ? vista : null, tienda: esCiudad ? null : vista });
      if (r.error) mostrarToast(r.error, "destructive");
      router.refresh();
    });

  // Un día: los repartidores como botones, cada uno con lo suyo. Con algo escrito en el buscador se ve la lista de todos (dice quién tiene el pedido).
  const elegirRepartidor = esCiudad && porRepartidor && !archivados && vista === "TODOS" && !busqueda.trim();
  const delDia = useMemo(() => {
    if (!esCiudad || !porRepartidor) return [];
    const nombres = [...new Set(filas.map((f) => f.courier ?? ""))];
    return nombres
      .map((c) => ({ courier: c, ...resumenRepartidor(filas.filter((f) => (f.courier ?? "") === c)) }))
      .sort((a, b) => (a.courier ? (b.courier ? a.courier.localeCompare(b.courier) : -1) : 1));
  }, [filas, esCiudad, porRepartidor]);
  const diaVisto = dia ?? hoy;
  // Los estados del delivery elegido, con su conteo (los botones de arriba de su lista).
  const conteosVista = useMemo(() => {
    if (!esCiudad || !porRepartidor || vista === "TODOS") return [];
    const suyas = filas.filter((f) => (vista === SIN_REPARTIDOR ? !f.courier : f.courier === vista));
    return ESTADOS_FILTRO.map(([id, nombre]) => ({ id: id as string, nombre: nombre as string, cuantos: suyas.filter((f) => (id === "SIN" ? !f.estado : f.estado === id)).length })).filter((c) => c.cuantos > 0);
  }, [filas, esCiudad, porRepartidor, vista]);

  // El resumen de lo que se ve con todos los filtros juntos: para el cierre y el pago de cada mensajero.
  // Los pedidos del usuario de prueba solo suman si se elige ese usuario.
  const { filas: queSuman, dePrueba } = paraResumen(visibles, esCiudad && vista === "TODOS");
  const resumen = sumasGrupo(queSuman);
  const fallidos = queSuman.filter((f) => f.estado === "FALLIDO").length;
  const hayFiltros = soloRespondieron || estados.length > 0 || !!tienda || !!tipo || !!busqueda || (esCiudad && vista !== "TODOS");
  const ordenesVisibles = useMemo(() => {
    const ids: string[] = [];
    for (const g of grupos) for (const f of g.filas) if (f.ordenId && !ids.includes(f.ordenId)) ids.push(f.ordenId);
    return ids;
  }, [grupos]);
  const alternarSeleccion = (id: string) =>
    setSeleccionados((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  const alternarGrupo = (ids: string[]) => {
    const todos = ids.length > 0 && ids.every((id) => seleccionados.includes(id));
    setSeleccionados((prev) => (todos ? prev.filter((id) => !ids.includes(id)) : [...new Set([...prev, ...ids])]));
  };
  const aplicarMasivo = (campo: "estado_asesores" | "estado" | "obs_asesores", valor: string) => {
    const ids = [...seleccionados];
    if (!ids.length) return;
    setMenuMasivo(null);
    if (campo === "obs_asesores") setObsMasiva("");
    const vLimpio = valor.trim() || null;
    const cambioLocal: Partial<FilaTablero> =
      campo === "estado_asesores"
        ? { estadoAsesores: vLimpio, ...( !esCiudad && grupoPorAsesores(valor) ? { grupo: grupoPorAsesores(valor)! } : {} ) }
        : campo === "estado"
          ? { estado: vLimpio }
          : { obsAsesores: vLimpio };
    const idSet = new Set(ids);
    const ahora = new Date().toISOString();
    setFilas((fs) => fs.map((f) => (idSet.has(f.itemId) ? { ...f, ...cambioLocal, editadoEn: ahora } : f)));
    empezar(async () => {
      // De a 10 por llamada: una sola con todas tardaba más de lo que el servidor aguanta y se cortaba a medias, sin avisar.
      let actualizadas = 0;
      let fallidas = 0;
      let primerError: string | undefined;
      const hechos = new Set<string>();
      try {
        for (let i = 0; i < ids.length; i += 10) {
          const lote = ids.slice(i, i + 10);
          const r = await cambiarCeldaMasivo(lote, campo, valor);
          if (r.error && !r.actualizadas) {
            fallidas += lote.length;
            primerError ??= r.error;
            continue;
          }
          actualizadas += r.actualizadas ?? 0;
          fallidas += r.fallidas ?? 0;
          primerError ??= r.primerError;
          for (const id of r.exitosos ?? lote) hechos.add(id);
        }
      } catch {
        primerError ??= "No se pudo terminar: vuelve a intentarlo con los que quedaron marcados.";
        fallidas = ids.length - actualizadas;
      }
      if (!actualizadas) mostrarToast(primerError ?? "No se pudo cambiar ningún pedido.", "destructive");
      else {
        const texto = `${actualizadas} pedido${actualizadas === 1 ? "" : "s"} actualizado${actualizadas === 1 ? "" : "s"}${fallidas ? ` · ${fallidas} con error${primerError ? `: ${primerError}` : ""}` : ""}.`;
        mostrarToast(texto, fallidas ? "destructive" : "success");
      }
      // Los que se cambiaron salen de la selección; los que fallaron quedan marcados para volver a intentarlo.
      setSeleccionados((prev) => (fallidas ? prev.filter((id) => !hechos.has(id)) : []));
      router.refresh();
    });
  };
  const limpiar = () => {
    setSoloRespondieron(false);
    setEstados([]);
    setTienda("");
    setTipo("");
    setBusqueda("");
    if (esCiudad) setVista("TODOS");
  };
  const cuantosFiltros = estados.length + (tienda ? 1 : 0) + (tipo ? 1 : 0);
  // Lo que se está filtrando, en etiquetas que se quitan con ✕ (como los filtros de Monday).
  const activos: { clave: string; texto: string; quitar: () => void }[] = [
    ...(soloRespondieron ? [{ clave: "whatsapp", texto: "WhatsApp sin responder", quitar: () => setSoloRespondieron(false) }] : []),
    ...(esCiudad && vista !== "TODOS" ? [{ clave: "vista", texto: `Repartidor: ${vista}`, quitar: () => setVista("TODOS") }] : []),
    ...(busqueda.trim() ? [{ clave: "busqueda", texto: `Buscar: «${busqueda.trim()}»`, quitar: () => setBusqueda("") }] : []),
    ...(estados.length
      ? [{ clave: "estados", texto: `Estado: ${estados.map((e) => ESTADOS_FILTRO.find(([id]) => id === e)?.[1] ?? e).join(", ")}`, quitar: () => setEstados([]) }]
      : []),
    ...(tienda ? [{ clave: "tienda", texto: `Tienda: ${tienda}`, quitar: () => setTienda("") }] : []),
    ...(tipo ? [{ clave: "tipo", texto: CAMBIOS_FILTRO.find(([id]) => id === tipo)?.[1] ?? tipo, quitar: () => setTipo("") }] : []),
  ];
  const filaSel = filas.find((f) => f.itemId === sel) ?? null;

  const pill = (f: FilaTablero, col: Columna) => {
    const valor = f[VALOR_ETIQUETA[col]] as string | null;
    const color = colorDe(col, valor);
    const abierto = menu?.fila.itemId === f.itemId && menu.col === col;
    const editable = puedeEscribir || (col === "estado_asesores" && puedeEditarAsesores);
    return (
      <button
        type="button"
        disabled={!editable}
        onClick={(e) => {
          if (abierto) {
            setMenu(null);
            return;
          }
          const rect = e.currentTarget.getBoundingClientRect();
          const margen = 8;
          const espacioAbajo = window.innerHeight - rect.bottom - margen;
          const espacioArriba = rect.top - margen;
          // Si no hay suficiente espacio debajo (como en la última fila) y arriba cabe mejor, abre hacia arriba.
          const abrirArriba = espacioAbajo < 220 && espacioArriba > espacioAbajo;
          const left = Math.max(margen, Math.min(rect.left, window.innerWidth - 200));
          setMenu({
            fila: f,
            col,
            left,
            ...(abrirArriba
              ? { bottom: window.innerHeight - rect.top + 4, maxHeight: Math.max(120, espacioArriba - 4) }
              : { top: rect.bottom + 4, maxHeight: Math.max(120, espacioAbajo - 4) }),
          });
        }}
        aria-haspopup="listbox"
        aria-expanded={abierto}
        aria-label={`${etiquetas[col].titulo}: ${valor ?? "vacío"}`}
        className={`block h-[38px] w-full px-2 text-xs font-semibold tracking-wide ${anilloFoco} ${editable ? "cursor-pointer" : "cursor-default"}`}
        style={color ? { background: color, color: textoSobre(color) } : { background: "var(--muted)", color: "var(--muted-foreground)" }}
      >
        {col === "estado" ? (valor === "ENTREGADO" && f.entregaParcial === "por_revisar" ? "ENTREGADO, POR REVISAR" : nombreEstado(valor, f.formaPago)) : (valor ?? "")}
      </button>
    );
  };

  const celda = (f: FilaTablero, campo: CampoNumero | CampoTexto, etiquetaAria: string, derecha = false) => {
    const esNum = campo in VALOR_NUMERO;
    const actual = f[(esNum ? VALOR_NUMERO[campo as CampoNumero] : VALOR_TEXTO[campo as CampoTexto]) as keyof FilaTablero] as string | number | null;
    const texto = actual === null || actual === undefined ? "" : String(actual);
    const editable = puedeEscribir || (campo === "obs_asesores" && puedeEditarAsesores);
    return (
      <input
        key={`${f.itemId}:${campo}:${texto}`}
        defaultValue={texto}
        readOnly={!editable}
        inputMode={esNum ? "decimal" : undefined}
        aria-label={`${etiquetaAria} de ${f.numero ?? "la fila"}`}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        onBlur={(e) => {
          const v = e.target.value.trim();
          if (v === texto) return;
          if (campo === "obs_asesores" && seleccionados.length > 1 && seleccionados.includes(f.itemId)) {
            aplicarMasivo("obs_asesores", v);
            return;
          }
          const local = esNum ? { [VALOR_NUMERO[campo as CampoNumero]]: v === "" ? null : Number(v.replace(",", ".")) } : { [VALOR_TEXTO[campo as CampoTexto]]: v || null };
          guardar(f.itemId, local as Partial<FilaTablero>, () => cambiarCelda(f.itemId, campo, v));
        }}
        className={`h-[38px] w-full border-0 bg-transparent px-2 text-[13px] focus:outline-2 focus:-outline-offset-2 focus:outline-primario ${derecha ? "text-right tabular-nums" : ""}`}
      />
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {puedeEscribir && (
          <button type="button" onClick={agregar} className={`boton-neon min-h-9 rounded-md px-3.5 text-[13px] font-medium text-white ${anilloFoco}`}>
            + {esCiudad ? "Agregar pedido" : "Agregar devolución"}
          </button>
        )}
        {esCiudad && puedeEscribir && (
          <button type="button" aria-pressed={cargando} onClick={() => setCargando((v) => !v)} className={`min-h-9 rounded-md border border-primario/40 bg-primario-suave px-3.5 text-[13px] font-medium text-primario ${anilloFoco}`}>
            Cargar pedidos
          </button>
        )}

        <label className="relative flex min-w-[12rem] flex-1 items-center sm:max-w-xs">
          <span className="sr-only">Buscar</span>
          <BuscarIcon aria-hidden="true" className="pointer-events-none absolute left-2.5 h-4 w-4 text-muted-foreground" />
          <input type="search" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar pedido o comentario" className={`${fieldClass} w-full pl-8`} />
        </label>
        {idsChat.length > 0 && <BotonSinResponder activo={soloRespondieron} datos={{ ...whatsapp, chats: chatsDelTablero, antes: null }} alPulsar={() => setSoloRespondieron((v) => !v)} />}
        <MenuDesplegable
          etiqueta={esCiudad ? "Repartidor" : "Tienda"}
          alineacion="izquierda"
          claseMenu="w-64 max-h-[60vh] overflow-y-auto"
          claseBoton={botonBarra(esCiudad && vista !== "TODOS")}
          contenidoBoton={
            <>
              <PersonaIcon aria-hidden="true" className="h-4 w-4" />
              {esCiudad ? (vista === "TODOS" ? "Repartidor" : vista) : `Tienda: ${vista}`}
              <span aria-hidden="true">▾</span>
            </>
          }
        >
          {(cerrar) =>
            vistas.map((v) => (
              <button
                key={v}
                type="button"
                role="menuitemradio"
                aria-checked={vista === v}
                onClick={() => {
                  setVista(v);
                  cerrar(true);
                }}
                className={claseOpcionMenu}
              >
                <Marca activa={vista === v} radio />
                {v === "TODOS" ? "Todos (consolidado)" : v}
              </button>
            ))
          }
        </MenuDesplegable>
        <MenuDesplegable
          etiqueta="Filtrar"
          alineacion="izquierda"
          claseMenu="w-80 max-h-[70vh] overflow-y-auto"
          claseBoton={botonBarra(cuantosFiltros > 0)}
          contenidoBoton={
            <>
              <FiltroIcon aria-hidden="true" className="h-4 w-4" />
              Filtrar{cuantosFiltros ? ` · ${cuantosFiltros}` : ""}
              <span aria-hidden="true">▾</span>
            </>
          }
        >
          {() => (
            <>
              <TituloGrupoMenu>Estado (uno o varios)</TituloGrupoMenu>
              {ESTADOS_FILTRO.map(([id, nombre]) => (
                <button key={id} type="button" role="menuitemcheckbox" aria-checked={estados.includes(id)} onClick={() => alternarEstado(id)} className={claseOpcionMenu}>
                  <Marca activa={estados.includes(id)} />
                  {nombre}
                </button>
              ))}
              {esCiudad && (
                <>
                  <TituloGrupoMenu>Tienda</TituloGrupoMenu>
                  {["", ...tiendas].map((t) => (
                    <button key={t || "todas"} type="button" role="menuitemradio" aria-checked={tienda === t} onClick={() => setTienda(t)} className={claseOpcionMenu}>
                      <Marca activa={tienda === t} radio />
                      {t || "Todas"}
                    </button>
                  ))}
                  <TituloGrupoMenu>Cambios, retiros y complementos</TituloGrupoMenu>
                  {[["", "Todos los pedidos"] as const, ...CAMBIOS_FILTRO].map(([id, nombre]) => (
                    <button key={id || "todos"} type="button" role="menuitemradio" aria-checked={tipo === id} onClick={() => setTipo(id)} className={claseOpcionMenu}>
                      <Marca activa={tipo === id} radio />
                      {nombre}
                    </button>
                  ))}
                </>
              )}
            </>
          )}
        </MenuDesplegable>
        {!esCiudad && (
          <MenuDesplegable
            etiqueta="Ordenar"
            alineacion="izquierda"
            claseMenu="w-72"
            claseBoton={botonBarra(orden !== ORDEN_INICIAL)}
            contenidoBoton={
              <>
                Orden: {ORDENES_DEVOLUCION.find((o) => o.id === orden)?.corto}
                <span aria-hidden="true">▾</span>
              </>
            }
          >
            {(cerrar) =>
              ORDENES_DEVOLUCION.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={orden === o.id}
                  onClick={() => {
                    cambiarOrden(o.id);
                    cerrar();
                  }}
                  className={claseOpcionMenu}
                >
                  <Marca activa={orden === o.id} radio />
                  {o.nombre}
                </button>
              ))
            }
          </MenuDesplegable>
        )}
        {esCiudad && (
          <MenuDesplegable
            etiqueta="Agrupar por"
            alineacion="izquierda"
            claseMenu="w-52"
            claseBoton={botonBarra(agrupar !== "dia")}
            contenidoBoton={
              <>
                <AgruparIcon aria-hidden="true" className="h-4 w-4" />
                Agrupar: {AGRUPAR_OPCIONES.find(([id]) => id === agrupar)?.[1]}
                <span aria-hidden="true">▾</span>
              </>
            }
          >
            {(cerrar) =>
              AGRUPAR_OPCIONES.map(([id, nombre]) => (
                <button
                  key={id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={agrupar === id}
                  onClick={() => {
                    setAgrupar(id);
                    cerrar(true);
                  }}
                  className={claseOpcionMenu}
                >
                  <Marca activa={agrupar === id} radio />
                  {nombre}
                </button>
              ))
            }
          </MenuDesplegable>
        )}
        {hayFiltros && (
          <button type="button" onClick={limpiar} className={`min-h-9 rounded-md px-2.5 text-[13px] font-medium text-primario underline-offset-2 hover:underline ${anilloFoco}`}>
            Limpiar filtros
          </button>
        )}
      </div>

      {activos.length > 0 && (
        <ul aria-label="Filtros puestos" className="m-0 -mt-2 flex list-none flex-wrap gap-1.5 p-0">
          {activos.map((a) => (
            <li key={a.clave}>
              <button type="button" onClick={a.quitar} aria-label={`Quitar el filtro ${a.texto}`} className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border border-primario/40 bg-primario-suave px-3 text-xs font-medium text-primario hover:bg-primario/15 ${anilloFoco}`}>
                {a.texto}
                <span aria-hidden="true">✕</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <p className="m-0 flex flex-wrap gap-x-4 gap-y-1 rounded-lg border border-primario/30 bg-primario-suave px-3 py-2 text-[13px]" aria-live="polite">
        <span>
          <b>{resumen.pedidos}</b> pedidos
        </span>
        <span>
          <b>{resumen.entregados}</b> entregados
        </span>
        <span>
          <b>{fallidos}</b> fallidos
        </span>
        <span>
          <b>{plata(resumen.cobrado)}</b> cobrado
        </span>
        <span>
          <b>{plata(resumen.porCobrar)}</b> por cobrar
        </span>
        <span>
          <b>{plata(resumen.costeEnvio)}</b> coste de envío
        </span>
        {dePrueba > 0 && (
          <span className="text-muted-foreground">
            sin contar {dePrueba} de prueba
          </span>
        )}
      </p>

      {puedeSeleccionar && seleccionados.length > 0 && (
        <div className="sticky top-2 z-30 flex flex-wrap items-center gap-2 rounded-lg border border-primario/40 bg-card px-3 py-2 text-xs shadow-md">
          <span className="font-semibold text-primario">
            {seleccionados.length} seleccionado{seleccionados.length === 1 ? "" : "s"}
          </span>
          {guardando && <span className="text-muted-foreground">Guardando…</span>}
          {!esCiudad && puedeEditarAsesores && (
            <>
              <div className="relative">
                <button
                  type="button"
                  disabled={guardando}
                  onClick={() => setMenuMasivo((m) => (m === "estado_asesores" ? null : "estado_asesores"))}
                  className={`rounded-md border border-border bg-muted px-2.5 py-1.5 font-medium hover:bg-muted/80 disabled:opacity-50 ${anilloFoco}`}
                >
                  Cambiar Estado asesores ▾
                </button>
                {menuMasivo === "estado_asesores" && (
                  <div role="listbox" aria-label="Estado asesores masivo" className="absolute top-9 left-0 z-30 grid min-w-48 gap-1 rounded-lg border border-border bg-card p-2 shadow-lg">
                    {etiquetas.estado_asesores.opciones.map((o) => (
                      <button key={o.nombre} type="button" onClick={() => aplicarMasivo("estado_asesores", o.nombre)} className={`rounded-md px-2.5 py-1.5 text-xs font-semibold ${anilloFoco}`} style={{ background: o.color, color: textoSobre(o.color) }}>
                        {o.nombre}
                      </button>
                    ))}
                    <button type="button" onClick={() => aplicarMasivo("estado_asesores", "")} className={`rounded-md bg-muted px-2.5 py-1.5 text-xs font-medium text-foreground-soft ${anilloFoco}`}>
                      Dejar vacío
                    </button>
                  </div>
                )}
              </div>
              <div className="relative">
                <button
                  type="button"
                  disabled={guardando}
                  onClick={() => setMenuMasivo((m) => (m === "obs_asesores" ? null : "obs_asesores"))}
                  className={`rounded-md border border-border bg-muted px-2.5 py-1.5 font-medium hover:bg-muted/80 disabled:opacity-50 ${anilloFoco}`}
                >
                  Cambiar Observaciones ▾
                </button>
                {menuMasivo === "obs_asesores" && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      aplicarMasivo("obs_asesores", obsMasiva);
                    }}
                    className="absolute top-9 left-0 z-30 grid w-64 gap-2 rounded-lg border border-border bg-card p-2.5 shadow-lg"
                  >
                    <input
                      type="text"
                      autoFocus
                      value={obsMasiva}
                      onChange={(e) => setObsMasiva(e.target.value)}
                      placeholder="Ej. 2 o 3er msj"
                      aria-label="Observación para los pedidos seleccionados"
                      className={`${fieldClass} w-full`}
                    />
                    <div className="flex items-center gap-1.5">
                      <button type="submit" className={`boton-neon flex-1 rounded-md px-2.5 py-1.5 text-xs font-semibold text-white ${anilloFoco}`}>
                        Aplicar
                      </button>
                      <button type="button" onClick={() => aplicarMasivo("obs_asesores", "")} className={`rounded-md bg-muted px-2.5 py-1.5 text-xs font-medium text-foreground-soft ${anilloFoco}`}>
                        Vaciar
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </>
          )}
          {puedeEscribir && (
            <div className="relative">
              <button
                type="button"
                disabled={guardando}
                onClick={() => setMenuMasivo((m) => (m === "estado" ? null : "estado"))}
                className={`rounded-md border border-border bg-muted px-2.5 py-1.5 font-medium hover:bg-muted/80 disabled:opacity-50 ${anilloFoco}`}
              >
                Cambiar Estado ▾
              </button>
              {menuMasivo === "estado" && (
                <div role="listbox" aria-label="Estado masivo" className="absolute top-9 left-0 z-30 grid min-w-48 gap-1 rounded-lg border border-border bg-card p-2 shadow-lg">
                  {etiquetas.estado.opciones.filter((o) => (ESTADOS_ELEGIBLES as readonly string[]).includes(o.nombre)).map((o) => (
                    <button key={o.nombre} type="button" onClick={() => aplicarMasivo("estado", o.nombre)} className={`rounded-md px-2.5 py-1.5 text-xs font-semibold ${anilloFoco}`} style={{ background: o.color, color: textoSobre(o.color) }}>
                      {nombreEstado(o.nombre)}
                    </button>
                  ))}
                  <button type="button" onClick={() => aplicarMasivo("estado", "")} className={`rounded-md bg-muted px-2.5 py-1.5 text-xs font-medium text-foreground-soft ${anilloFoco}`}>
                    Dejar vacío
                  </button>
                </div>
              )}
            </div>
          )}
          <button type="button" disabled={guardando} onClick={() => { setSeleccionados([]); setMenuMasivo(null); }} className={`ml-auto rounded-md px-2 py-1 text-muted-foreground hover:text-foreground ${anilloFoco}`}>
            Limpiar
          </button>
        </div>
      )}

      {agregando && esCiudad && puedeEscribir && (
        <AgregarPedidoManual dia={diaVisto} courierInicial={vista !== "TODOS" && vista !== SIN_REPARTIDOR ? vista : null} alCerrar={() => setAgregando(false)} />
      )}
      {cargando && esCiudad && puedeEscribir && (
        <AsignacionDelivery key={vista} hoy={diaVisto} courierInicial={vista !== "TODOS" && vista !== SIN_REPARTIDOR ? vista : null} alCerrar={() => setCargando(false)} />
      )}

      {esCiudad && porRepartidor && !archivados && (
        <CabeceraDia
          dia={diaVisto}
          hoy={hoy}
          deliverys={delDia}
          elegido={vista === "TODOS" ? null : vista === SIN_REPARTIDOR ? "" : vista}
          alElegir={(c) => {
            setEstados([]);
            setVista(c === null ? "TODOS" : c || SIN_REPARTIDOR);
          }}
          alCambiarDia={(d) => router.push(`/despacho-ciudad?desde=${d}&hasta=${d}`)}
          conteos={conteosVista}
          estados={estados}
          alFiltrar={(id) => setEstados((es) => (id === "" || (es.length === 1 && es[0] === id) ? [] : [id]))}
        />
      )}
      {esCiudad && porRepartidor && !archivados && vista !== "TODOS" && vista !== SIN_REPARTIDOR && (
        <PaquetesPorRecibir
          filas={filas.filter((f) => f.courier === vista)}
          puedeEscribir={puedeEscribir}
          alMarcoMal={(f) => setCambioEstado({ fila: f, estado: "ENTREGADO", porQue: "El delivery se equivocó al marcarlo" })}
        />
      )}
      {elegirRepartidor && (
        <p className="m-0 rounded-lg border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
          {delDia.length ? "Escoge un delivery para ver sus pedidos del día, o escribe un número de pedido en el buscador para ver quién lo tiene." : "Nadie tiene pedidos este día. Usa «Cargar pedidos» para asignárselos con la pistola."}
        </p>
      )}

      <div className="grid grid-cols-1 items-start gap-4 min-[1300px]:grid-cols-[minmax(0,1fr)_auto]">
        <div className="flex min-w-0 flex-col gap-5">
          {(elegirRepartidor ? [] : grupos).map((g) => {
            const abierto = !cerrados[g.clave];
            const limite = Math.max(limites[g.clave] ?? FILAS_POR_TANDA, FILAS_POR_TANDA);
            return (
              <section key={g.clave} aria-label={g.titulo} onDragOver={(e) => e.preventDefault()} onDrop={soltar(g.clave)} className={`flex flex-col gap-1.5 rounded-xl ${arrastrando ? "outline-2 outline-offset-4 outline-primario/30 outline-dashed" : ""}`}>
                <div className="flex items-center gap-3">
                  <button type="button" aria-expanded={abierto} onClick={() => setCerrados((c) => ({ ...c, [g.clave]: abierto }))} className={`text-base font-bold ${anilloFoco}`} style={{ color: g.color }}>
                    {abierto ? "▾" : "▸"} {g.titulo}
                  </button>
                  <span className="text-xs text-muted-foreground">
                    {g.filas.length} pedido{g.filas.length === 1 ? "" : "s"}
                  </span>
                </div>
                {abierto && (
                  <div className="overflow-x-auto rounded-[10px] border border-border bg-card" style={{ borderLeft: `4px solid ${g.color}` }}>
                    <table className="w-full border-separate border-spacing-0 text-[13px]">
                      <thead>
                        <tr>
                          <th scope="col" className={`${th} min-w-36`}>
                            <div className="flex items-center gap-1.5">
                              {puedeSeleccionar && g.filas.length > 0 && (
                                <input
                                  type="checkbox"
                                  aria-label={`Seleccionar todos los pedidos de ${g.titulo}`}
                                  checked={g.filas.every((f) => seleccionados.includes(f.itemId))}
                                  onChange={() => alternarGrupo(g.filas.map((f) => f.itemId))}
                                  className="h-3.5 w-3.5 accent-primario"
                                />
                              )}
                              <span>Pedido</span>
                            </div>
                          </th>
                          {esCiudad && <th scope="col" className={`${th} min-w-24`}>Tienda</th>}
                          <th scope="col" className={`${th} min-w-24`}>Actualizado</th>
                          <th scope="col" className={`${th} min-w-36`}>Repartidor</th>
                          <th scope="col" className={`${th} min-w-28`}>Estado</th>
                          <th scope="col" className={`${th} min-w-24`}>Edo. pago</th>
                          {esCiudad && <th scope="col" className={`${th} min-w-28`}>Forma de pago</th>}
                          <th scope="col" className={`${th} min-w-24 text-right`}>$ Por cobrar</th>
                          {esCiudad && <th scope="col" className={`${th} min-w-24 text-right`}>$ Cobrado</th>}
                          <th scope="col" className={`${th} min-w-24`}>Comprobante</th>
                          <th scope="col" className={`${th} min-w-48`}>Comentario</th>
                          <th scope="col" className={`${th} min-w-20 text-right`}>Coste envío</th>
                          {esCiudad ? (
                            <th scope="col" className={`${th} min-w-32`}>Cambio / retiro / turno</th>
                          ) : (
                            <>
                              <th scope="col" className={`${th} min-w-32`}>Estado asesores</th>
                              <th scope="col" className={`${th} min-w-52`}>Observaciones asesores</th>
                            </>
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {(g.filas.length > limite ? g.filas.slice(0, limite) : g.filas).map((f) => (
                          <tr key={f.itemId} data-orden={f.ordenId ?? undefined} aria-current={f.ordenId && f.ordenId === ultimaFicha ? "true" : undefined} draggable={puedeEscribir} onDragStart={() => setArrastrando(f.itemId)} onDragEnd={() => setArrastrando(null)} className={sel === f.itemId || (f.ordenId && f.ordenId === ultimaFicha) ? "[&>td]:bg-primario-suave" : "hover:[&>td]:bg-muted/60"}>
                            <td className={td} style={{ borderLeft: `4px solid ${g.color}` }}>
                              <div className="flex items-center gap-1 pr-1">
                                {puedeSeleccionar && (
                                  <input
                                    type="checkbox"
                                    aria-label={`Seleccionar ${f.numero ?? "la fila"}`}
                                    checked={seleccionados.includes(f.itemId)}
                                    onChange={() => alternarSeleccion(f.itemId)}
                                    className="ml-1.5 h-3.5 w-3.5 shrink-0 accent-primario"
                                  />
                                )}
                                {puedeEscribir && (
                                  <span aria-hidden="true" className="cursor-grab pl-1 text-muted-foreground">
                                    ⋮⋮
                                  </span>
                                )}
                                {/* El número de pedido nunca se encoge a nada (18 dic 2026, asesor de Kenku: «no se ve el número de pedido»): con el casillero, el asa, «Desde su panel», «Chat» y «Abrir» el campo quedaba en 16 px y el número no se leía; con un mínimo, la columna crece. */}
                                <div className="min-w-[4.5rem] flex-1 font-semibold">
                                  {!puedeEscribir && veChat && f.ordenId ? (
                                    <button
                                      type="button"
                                      onClick={() => abrirFicha(f.ordenId)}
                                      title="Abrir ficha del pedido y chat"
                                      className={`h-[38px] w-full cursor-pointer truncate px-2 text-left text-[13px] font-semibold hover:text-primario hover:underline ${anilloFoco}`}
                                    >
                                      {f.numero ?? "—"}
                                    </button>
                                  ) : (
                                    celda(f, "numero", "Número de pedido")
                                  )}
                                </div>
                                {/* Marcado por el repartidor desde su panel (24 nov 2026): se ve aquí al instante. */}
                                {f.desdePanel && (
                                  <span title={f.marcadoEn ? `Marcado desde su panel el ${formatoFecha(f.marcadoEn, "es-PA", { timeZone: "America/Panama", dateStyle: "short", timeStyle: "short" })}` : "Marcado desde su panel"} className="shrink-0 rounded-full bg-primario-suave px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap text-[#5b2386]">
                                    desde su panel
                                  </span>
                                )}
                                {veChat && f.ordenId && (
                                  <button
                                    type="button"
                                    onClick={() => abrirFicha(f.ordenId)}
                                    className={`inline-flex shrink-0 items-center gap-2 rounded px-1.5 py-1 text-xs whitespace-nowrap text-success ${sinResponder[f.ordenId] ? "bg-success-soft font-bold" : "font-medium hover:bg-muted"} ${anilloFoco}`}
                                    aria-label={`Abrir pedido y chat de ${f.numero ?? "la fila"}${sinResponder[f.ordenId] ? `: ${sinResponder[f.ordenId]} ${sinResponder[f.ordenId] === 1 ? "mensaje sin responder" : "mensajes sin responder"} por WhatsApp` : ""}`}
                                  >
                                    {!!sinResponder[f.ordenId] && <LogoConCuenta n={sinResponder[f.ordenId]} />}
                                    Chat
                                  </button>
                                )}
                                <button type="button" onClick={() => setSel(f.itemId)} className={`rounded px-1.5 py-1 text-xs font-medium text-primario hover:bg-primario-suave ${anilloFoco}`} aria-label={`Abrir ${f.numero ?? "la fila"}`}>
                                  Abrir
                                </button>
                              </div>
                            </td>
                            {esCiudad && (
                              <td className={td}>
                                {pill(f, "tienda")}
                              </td>
                            )}
                            <td className={`${td} px-2 text-xs text-muted-foreground`}>{f.editadoEn || f.actualizado ? <FechaHora iso={(f.editadoEn ?? f.actualizado)!} /> : "—"}</td>
                            <td className={td}>
                              {pill(f, "courier")}
                            </td>
                            <td className={td}>
                              {pill(f, "estado")}
                            </td>
                            <td className={td}>
                              {pill(f, "edo_pago")}
                            </td>
                            {esCiudad && (
                              <td className={td}>
                                {pill(f, "forma_pago")}
                              </td>
                            )}
                            <td className={td}>
                              {/* Pagado por adelantado: acreditado, el repartidor no cobra; sin acreditar, el pedido no se entrega (27 dic 2026). */}
                              {f.prepago === "todo" ? (
                                <span title="El cliente ya pagó («Pagado por adelantado» en su ficha): no se cobra al entregar" className="mx-2 inline-block rounded-full bg-primario-suave px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap text-primario">
                                  Ya pagado · no cobrar
                                </span>
                              ) : (
                                celda(f, "por_cobrar", "$ Por cobrar", true)
                              )}
                              {f.prepago === "espera" && <span title="Pagado por adelantado: Conciliación todavía no confirma el dinero" className="block px-2 pb-1 text-[11px] font-semibold text-destructive">Pago en espera: no entregar</span>}
                              {f.prepago === "parte" && <span className="block px-2 pb-1 text-[11px] font-semibold text-primario">Uno de sus pedidos ya está pagado</span>}
                            </td>
                            {esCiudad && (
                              <td className={td}>
                                {celda(f, "cobrado", "$ Cobrado", true)}
                              </td>
                            )}
                            <td className={td}>
                              <button type="button" onClick={() => setSel(f.itemId)} className={`h-[38px] w-full px-2 text-left text-xs ${f.comprobantes ? "font-semibold text-primario" : "text-muted-foreground"} ${anilloFoco}`}>
                                {f.comprobantes ? `Ver (${f.comprobantes})` : puedeEscribir ? "+ Subir" : "—"}
                              </button>
                            </td>
                            <td className={td}>
                              {celda(f, "comentario", "Comentario")}
                            </td>
                            <td className={td}>
                              {celda(f, "coste_envio", "Coste envío", true)}
                            </td>
                            {esCiudad ? (
                              <td className={td}>
                                {pill(f, "turno")}
                              </td>
                            ) : (
                              <>
                                <td className={td}>
                                  {pill(f, "estado_asesores")}
                                </td>
                                <td className={td}>
                                  {celda(f, "obs_asesores", "Observaciones asesores")}
                                </td>
                              </>
                            )}
                          </tr>
                        ))}
                        {!g.filas.length && (
                          <tr>
                            <td colSpan={esCiudad ? 13 : 12} className="px-3 py-4 text-center text-xs text-muted-foreground">
                              {puedeEscribir ? "Sin pedidos: arrastra uno aquí o agrega uno nuevo." : "Sin pedidos."}
                            </td>
                          </tr>
                        )}
                      </tbody>
                      <tfoot>
                        <tr>
                          <td colSpan={esCiudad ? 7 : 5} className="bg-muted px-3 py-2 text-xs text-muted-foreground">
                            {g.sumas.entregados} de {g.sumas.pedidos} entregados
                          </td>
                          <td className="bg-muted px-2 py-2 text-right text-xs font-semibold tabular-nums">{plata(g.sumas.porCobrar)}</td>
                          {esCiudad && <td className="bg-muted px-2 py-2 text-right text-xs font-semibold tabular-nums">{plata(g.sumas.cobrado)}</td>}
                          <td colSpan={2} className="bg-muted" />
                          <td className="bg-muted px-2 py-2 text-right text-xs font-semibold tabular-nums">{plata(g.sumas.costeEnvio)}</td>
                          <td colSpan={esCiudad ? 1 : 2} className="bg-muted" />
                        </tr>
                      </tfoot>
                    </table>
                    {g.filas.length > limite && <MasFilas mostradas={limite} total={g.filas.length} verMas={() => setLimites((l) => ({ ...l, [g.clave]: limite + FILAS_POR_TANDA }))} />}
                  </div>
                )}
              </section>
            );
          })}
        </div>
        {filaSel && <PanelFila key={filaSel.itemId} fila={filaSel} puedeEscribir={puedeEscribir} puedeArchivar={puedeArchivar} archivada={archivados} onAbrirChat={veChat && filaSel.ordenId ? () => abrirFicha(filaSel.ordenId) : undefined} alCerrar={() => setSel(null)} />}
      </div>
      <FichaPedido id={fichaOrdenId} orden={ordenesVisibles} alCerrar={() => setFichaOrdenId(null)} alIr={abrirFicha} />
      {cambioEstado && <CambiarEstado key={cambioEstado.fila.itemId} fila={cambioEstado.fila} estadoInicial={cambioEstado.estado} porQueInicial={cambioEstado.porQue} alCerrar={() => setCambioEstado(null)} />}
      {(menu || menuMasivo) && <button type="button" aria-label="Cerrar la lista" onClick={() => { setMenu(null); setMenuMasivo(null); }} className="fixed inset-0 z-20 cursor-default bg-transparent" />}
      {menu && (
        <div
          role="listbox"
          aria-label={etiquetas[menu.col].titulo}
          style={{ left: menu.left, top: menu.top, bottom: menu.bottom, maxHeight: menu.maxHeight }}
          className="fixed z-30 grid min-w-48 gap-1 overflow-y-auto rounded-lg border border-border bg-card p-2 shadow-lg"
        >
          {etiquetas[menu.col].opciones.map((o) => {
            const valor = menu.fila[VALOR_ETIQUETA[menu.col]] as string | null;
            // Pospuesto se elige como «Por devolver a bodega» y Desintegrado ya no se elige (sigue saliendo en lo viejo).
            if (menu.col === "estado" && !(ESTADOS_ELEGIBLES as readonly string[]).includes(o.nombre) && o.nombre !== valor) return null;
            if (o.retirado && o.nombre !== valor) return null;
            return (
              <button
                key={o.nombre}
                type="button"
                role="option"
                aria-selected={o.nombre === valor}
                onClick={() => etiqueta(menu.fila, menu.col, o.nombre)}
                className={`rounded-md px-2.5 py-1.5 text-xs font-semibold ${anilloFoco}`}
                style={{ background: o.color, color: textoSobre(o.color) }}
              >
                {menu.col === "estado" ? nombreEstado(o.nombre, menu.fila.formaPago) : o.nombre}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => etiqueta(menu.fila, menu.col, "")}
            className={`rounded-md bg-muted px-2.5 py-1.5 text-xs font-medium text-foreground-soft ${anilloFoco}`}
          >
            Dejar vacío
          </button>
        </div>
      )}
    </div>
  );
}

/** El panel de una fila: comprobantes (subir y ver), actualizaciones del equipo, el registro de quién cambió qué, y archivar o restaurar la fila. */
/** Cuántas filas de un grupo se dibujan de entrada y cuántas más cada vez que se llega al final. */
const FILAS_POR_TANDA = 200;

/**
 * El final de un grupo con más filas de las dibujadas: al acercarse con el scroll dibuja la tanda siguiente sola (se trabaja igual que con todas a la
 * vista); el botón queda por si el navegador no avisa.
 */
function MasFilas({ mostradas, total, verMas }: { mostradas: number; total: number; verMas: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const verMasRef = useRef(verMas);
  useEffect(() => {
    verMasRef.current = verMas;
  });
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const obs = new IntersectionObserver((entradas) => {
      if (entradas.some((e) => e.isIntersecting)) verMasRef.current();
    }, { rootMargin: "600px 0px" });
    obs.observe(el);
    return () => obs.disconnect();
  }, [mostradas]);
  return (
    <div ref={ref} className="flex items-center justify-center gap-2 border-t border-border px-3 py-2 text-xs text-muted-foreground">
      Mostrando {mostradas.toLocaleString("es-PA")} de {total.toLocaleString("es-PA")}
      <button type="button" onClick={verMas} className={`rounded-md px-2 py-1 font-medium text-primario hover:bg-primario-suave ${anilloFoco}`}>
        Ver más
      </button>
    </div>
  );
}

function PanelFila({
  fila,
  puedeEscribir,
  puedeArchivar,
  archivada,
  onAbrirChat,
  alCerrar,
}: {
  fila: FilaTablero;
  puedeEscribir: boolean;
  puedeArchivar: boolean;
  archivada: boolean;
  onAbrirChat?: () => void;
  alCerrar: () => void;
}) {
  const { mostrarToast } = useToast();
  const router = useRouter();
  const [detalle, setDetalle] = useState<DetalleFila | null>(null);
  const [texto, setTexto] = useState("");
  const [confirmar, setConfirmar] = useState(false);
  const archivarORestaurar = () =>
    empezar(async () => {
      const r = archivada ? await restaurarFila(fila.itemId) : await archivarFila(fila.itemId);
      if (r.error) return mostrarToast(r.error, "destructive");
      mostrarToast(archivada ? "Fila restaurada: vuelve a su tablero." : "Fila archivada: la encuentras en «Archivados».", "success");
      alCerrar();
      router.refresh();
    });
  const [ocupado, empezar] = useTransition();
  const archivo = useRef<HTMLInputElement>(null);
  const cargar = () =>
    detalleFila(fila.itemId).then((d) => {
      if ("error" in d) mostrarToast(d.error, "destructive");
      else setDetalle(d);
    });
  useEffect(() => {
    let vivo = true;
    detalleFila(fila.itemId).then((d) => vivo && !("error" in d) && setDetalle(d));
    return () => {
      vivo = false;
    };
  }, [fila.itemId, fila.editadoEn]);
  return (
    <aside aria-label={`Pedido ${fila.numero ?? ""}`} className="flex w-full flex-col gap-4 rounded-2xl border border-border bg-card p-4 min-[1300px]:sticky min-[1300px]:top-4 min-[1300px]:w-[380px]">
      <div className="flex items-center justify-between gap-2">
        <h2 className="m-0 text-lg font-bold">Pedido {fila.numero ?? "sin número"}</h2>
        <div className="flex items-center gap-1.5">
          {onAbrirChat && (
            <button type="button" onClick={onAbrirChat} className={`rounded-md border border-border px-3 py-1.5 text-sm font-medium text-primario hover:bg-primario-suave ${anilloFoco}`}>
              Abrir chat
            </button>
          )}
          <button type="button" onClick={alCerrar} className={`rounded-md border border-border px-3 py-1.5 text-sm ${anilloFoco}`}>
            Cerrar
          </button>
        </div>
      </div>
      <p className="m-0 text-[13px] text-muted-foreground">{[fila.tienda, fila.courier, fila.estado ?? "sin estado", fila.dia ? diaTexto(fila.dia) : fila.grupo].filter(Boolean).join(" · ")}</p>
      {!fila.ordenId && fila.numero && <p className="m-0 rounded-md bg-warning-soft px-3 py-2 text-xs">No se encontró este pedido en el sistema: revisa el número y la tienda.</p>}

      <section className="flex flex-col gap-2" aria-labelledby="t-comp">
        <h3 id="t-comp" className="m-0 text-[13px] font-semibold">
          Comprobante
        </h3>
        {detalle?.comprobantes.length ? (
          <VisorArchivos archivos={detalle.comprobantes} titulo="Comprobante" />
        ) : (
          <p className="m-0 text-xs text-muted-foreground">{detalle ? "Sin comprobante." : "Cargando…"}</p>
        )}
        {puedeEscribir && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const datos = new FormData(e.currentTarget);
              empezar(async () => {
                const r = await subirComprobante(fila.itemId, datos);
                if (r.error) mostrarToast(r.error, "destructive");
                else {
                  if (archivo.current) archivo.current.value = "";
                  mostrarToast("Comprobante subido.", "success");
                  await cargar();
                  router.refresh();
                }
              });
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <label className="text-xs text-muted-foreground">
              <span className="sr-only">Foto o PDF del comprobante</span>
              <input ref={archivo} type="file" name="archivo" accept="image/jpeg,image/png,image/webp,image/heic,application/pdf" required className="max-w-[14rem] text-xs" />
            </label>
            <button type="submit" disabled={ocupado} className={`rounded-md border border-border px-3 py-1.5 text-xs font-medium ${anilloFoco}`}>
              Subir
            </button>
          </form>
        )}
      </section>

      <section className="flex flex-col gap-2" aria-labelledby="t-notas">
        <h3 id="t-notas" className="m-0 text-[13px] font-semibold">
          Actualizaciones
        </h3>
        {puedeEscribir && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              empezar(async () => {
                const r = await comentarFila(fila.itemId, texto);
                if (r.error) mostrarToast(r.error, "destructive");
                else {
                  setTexto("");
                  await cargar();
                }
              });
            }}
            className="flex flex-col gap-1.5"
          >
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              Escribe una actualización
              <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={3} maxLength={2000} className={`${fieldClass} resize-y`} />
            </label>
            <button type="submit" disabled={ocupado || !texto.trim()} className={`boton-neon self-start rounded-md px-3 py-1.5 text-xs font-medium text-white ${anilloFoco}`}>
              Publicar
            </button>
          </form>
        )}
        {detalle?.notas.map((n) => (
          <div key={n.id} className="rounded-lg border border-border/70 p-2.5 text-[13px]">
            <div className="text-xs font-semibold">
              {n.autor} <span className="font-normal text-muted-foreground">· <FechaHora iso={n.cuando} /></span>
            </div>
            <p className="m-0 mt-1 whitespace-pre-line">{n.texto}</p>
          </div>
        ))}
      </section>

      <section className="flex flex-col gap-1" aria-labelledby="t-act">
        <h3 id="t-act" className="m-0 text-[13px] font-semibold">
          Registro de actividad
        </h3>
        {detalle?.actividad.length ? (
          detalle.actividad.map((a) => (
            <p key={a.id} className="m-0 border-b border-border/50 py-1 text-xs">
              {a.texto} <span className="text-muted-foreground">· {a.autor}, <FechaHora iso={a.cuando} /></span>
            </p>
          ))
        ) : (
          <p className="m-0 text-xs text-muted-foreground">{fila.origen === "monday" && !fila.editadoEn ? "Viene de Monday: todavía no se cambió en el sistema." : "Sin cambios registrados."}</p>
        )}
      </section>

      {puedeArchivar && (
        <section className="flex flex-col gap-2 border-t border-border pt-3" aria-label={archivada ? "Restaurar" : "Archivar"}>
          {archivada ? (
            <>
              <p className="m-0 text-xs text-muted-foreground">Esta fila está archivada: no cuenta en el pedido ni en Cobros.</p>
              <button type="button" disabled={ocupado} onClick={archivarORestaurar} className={`boton-neon self-start rounded-md px-3 py-1.5 text-xs font-medium text-white ${anilloFoco}`}>
                Restaurar al tablero
              </button>
            </>
          ) : confirmar ? (
            <>
              <p className="m-0 text-xs">¿Archivar esta fila? Sale del tablero y deja de contar en el pedido y en Cobros. No se borra: la puedes restaurar desde «Archivados».</p>
              <div className="flex gap-2">
                <button type="button" disabled={ocupado} onClick={archivarORestaurar} className={`rounded-md bg-destructive px-3 py-1.5 text-xs font-medium text-white ${anilloFoco}`}>
                  Sí, archivar
                </button>
                <button type="button" onClick={() => setConfirmar(false)} className={`rounded-md border border-border px-3 py-1.5 text-xs ${anilloFoco}`}>
                  Cancelar
                </button>
              </div>
            </>
          ) : (
            <button type="button" onClick={() => setConfirmar(true)} className={`self-start rounded-md border border-border px-3 py-1.5 text-xs font-medium text-foreground-soft hover:bg-muted ${anilloFoco}`}>
              Archivar fila
            </button>
          )}
        </section>
      )}
    </aside>
  );
}
