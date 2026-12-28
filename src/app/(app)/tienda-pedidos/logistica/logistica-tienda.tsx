"use client";

import { Suspense, use, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Indicador, Pastilla, TableroIndicadores } from "@/components/panel/piezas-panel";
import { TablaDatos, type ColumnaTabla } from "@/components/tabla/tabla-datos";
import { formatearMoneda } from "@/lib/formato";
import { AlertaIcon, CalendarioIcon, CerrarIcon, CheckIcon, EnvioIcon, InventarioIcon } from "@/lib/nav-icons";
import type { PedidoFila } from "@/lib/tienda/datos";
import {
  DIAS_DEMORA,
  DIAS_SIN_MOVIMIENTO,
  anuladoPorEtiqueta,
  diasDesde,
  diasSinMovimiento,
  entregaPromedio,
  estadosDeGuia,
  etapaConEntrega,
  etapaLogistica,
  listoParaPreparar,
  sinTransportista,
} from "@/lib/tienda/logistica";
import { situacionDeEntrega } from "@/lib/tienda/estado-entrega";
import { fieldClassSm } from "@/components/ui/field";
import { diaPanama } from "@/lib/tienda/resumen";
import { columnaProgramado } from "../columnas-extra";
import { GestionLogistica } from "./gestion-logistica";
import { FichaPedido } from "../ficha-pedido";
import { COLUMNAS, ICONOS, NOMBRE, defPedidos, type Contexto } from "../pedidos-tienda";

type Vista =
  | "preparar_hoy"
  | "preparar_despues"
  | "en_ruta"
  | "novedad"
  | "sin_movimiento"
  | "sin_transportista"
  | "demorados"
  | "entregados"
  | "devueltos"
  | "anulados"
  | "sin_zona"
  | "verificar"
  | "gestionados";

/** Una fila de Monday sin pedido en el sistema («A verificar»). */
export interface SinPedidoMonday {
  /** La guía de SISCORE, cuando la fila es de una guía y no de Monday. */
  guia?: string;
  numero: string;
  tablero: string;
  estado: string;
  nota: string | null;
  repartidor: string | null;
  fecha: string | null;
}

/** Las columnas de Pedidos, con «Días» (desde el pedido), «Programado» y «Logística» en lugar de «Estado»; la transportista, visible. */
function columnasLogistica(hoy: string, multiTienda: boolean, puedeEscribir: boolean): ColumnaTabla<PedidoFila, Contexto>[] {
  const dias: ColumnaTabla<PedidoFila, Contexto> = {
    id: "dias",
    label: "Días",
    descripcion: "Días desde el pedido (Shopify no trae la fecha de despacho). En rojo, en ruta hace 5 días o más.",
    ocultable: true,
    clase: "text-right tabular-nums whitespace-nowrap",
    render: (p) => {
      const d = diasDesde(diaPanama(p.creado), hoy);
      return <span className={p.estado === "en_camino" && d >= DIAS_DEMORA ? "font-semibold text-destructive" : undefined}>{d}</span>;
    },
  };
  // Días sin movimiento (1 dic 2026, como Mi Reto Digital): desde el último registro de la guía o de Monday; solo de los que siguen en ruta.
  const sinMov: ColumnaTabla<PedidoFila, Contexto> = {
    id: "sin_movimiento",
    label: "Sin mov.",
    descripcion: `Días desde el último movimiento de la guía (Servientrega) o de Monday; sin registro, desde que salió. En rojo, ${DIAS_SIN_MOVIMIENTO} días o más.`,
    ocultable: true,
    clase: "text-right tabular-nums whitespace-nowrap",
    render: (p) => {
      if (etapaConEntrega(p.estado, p.entrega) !== "en_ruta") return <span className="text-muted-foreground">—</span>;
      const d = diasSinMovimiento(p, hoy);
      return <span className={d >= DIAS_SIN_MOVIMIENTO ? "font-semibold text-destructive" : undefined}>{d} {d === 1 ? "día" : "días"}</span>;
    },
  };
  const etapa: ColumnaTabla<PedidoFila, Contexto> = {
    id: "logistica",
    label: "Logística",
    ocultable: true,
    render: (p) => {
      if (p.aVerificar)
        return (
          <span className="inline-flex max-w-[22rem] items-center gap-1.5" title={p.aVerificar}>
            <Pastilla tono="peligro">A verificar</Pastilla>
            <span className="truncate text-xs text-muted-foreground">{p.aVerificar}</span>
          </span>
        );
      const e = etapaConEntrega(p.estado, p.entrega);
      const monday = p.entrega
        ? `${p.entrega.fuente === "siscore" ? `Servientrega${p.entrega.guia ? ` · guía ${p.entrega.guia}` : ""}` : "Monday"}: ${p.entrega.estado ?? "sin estado"}${p.entrega.fuente !== "siscore" && p.entrega.repartidor ? ` · ${p.entrega.repartidor}` : ""}${p.entrega.fecha ? ` · ${p.entrega.fecha}` : ""}${p.entrega.visitas ? ` · ${p.entrega.visitas} ${p.entrega.visitas === 1 ? "visita" : "visitas"} sin entregar` : ""}${p.entrega.causa ? ` · ${p.entrega.causa}` : ""}`
        : undefined;
      if (e === "entregado")
        return (
          <span title={monday}>
            <Pastilla tono="exito">Entregado</Pastilla>
          </span>
        );
      if (e === "devuelto")
        return (
          <span title={monday}>
            <Pastilla tono="peligro">{p.entrega ? situacionDeEntrega(p.entrega).etiqueta : "Rechazado"}</Pastilla>
          </span>
        );
      if (anuladoPorEtiqueta(p.etiquetas))
        return (
          <span title={monday ?? "Etiqueta ANULADO/VERIFICADO o Cancelado: no se prepara y se procede a cancelar."}>
            <Pastilla tono="neutro">Anulado</Pastilla>
          </span>
        );
      return etapaLogistica(p.estado) === "en_ruta" ? (
        <span title={monday}>
          <Pastilla tono={p.entrega && situacionDeEntrega(p.entrega).gestion ? "aviso" : undefined}>{p.entrega?.estado ? situacionDeEntrega(p.entrega).etiqueta : "En ruta"}</Pastilla>
        </span>
      ) : listoParaPreparar(p.programado, p.provincia, hoy) ? (
        <Pastilla tono="aviso">Por preparar</Pastilla>
      ) : (
        <Pastilla tono="neutro">Programado</Pastilla>
      );
    },
  };
  // Gestionado (12 dic 2026): saca el pedido de las listas de pendientes aunque no se haya recibido (cancelado, rechazado, no salió…).
  const gestion: ColumnaTabla<PedidoFila, Contexto> = {
    id: "gestion",
    label: "Gestión",
    descripcion: "«Gestionado» saca el pedido de las listas de pendientes (queda en «Gestionados»). Un pedido con etiqueta de motivo MOT-… ya cuenta como gestionado.",
    ocultable: true,
    render: (p) =>
      etapaConEntrega(p.estado, p.entrega) === "entregado" && !p.gestion ? <span className="text-muted-foreground">—</span> : <GestionLogistica pedido={p} puedeEscribir={puedeEscribir} />,
  };
  const base = COLUMNAS.filter((c) => (multiTienda || c.id !== "tienda") && c.id !== "estado").map((c) => (c.id === "transportista" ? { ...c, oculta: false } : c));
  const i = base.findIndex((c) => c.id === "fecha") + 1;
  const j = base.findIndex((c) => c.id === "total") + 1;
  return [...base.slice(0, i), dias, sinMov, columnaProgramado(hoy), ...base.slice(i, j), etapa, gestion, ...base.slice(j)];
}

/**
 * Logística (12 nov 2026, como Mi Reto Digital, con lo que hay): tarjetas que filtran la lista —por preparar hoy (en las mañanas), programados para
 * después, en ruta por zona, demorados y sin zona— y la lista con la barra y la ficha de Pedidos. Solo lectura.
 */
/** Los pedidos cerrados que llegan detrás de la página (`pedidosCerrados`). */
export interface CerradosLogistica {
  pedidos: PedidoFila[];
  error: string | null;
}

/** Espera los cerrados (dentro de un Suspense, sin tapar nada) y se los pasa a la lista apenas llegan. */
function RecibirCerrados({ promesa, alLlegar }: { promesa: Promise<CerradosLogistica>; alLlegar: (c: CerradosLogistica) => void }) {
  const cerrados = use(promesa);
  useEffect(() => {
    alLlegar(cerrados);
  }, [cerrados, alLlegar]);
  return null;
}

export function LogisticaTienda({
  pedidos: abiertos,
  codigoPais,
  tiendas,
  hoy,
  sinPedido = [],
  puedeEscribir = false,
  pedidosCerrados,
}: {
  pedidos: PedidoFila[];
  codigoPais: string;
  tiendas: Record<string, string>;
  hoy: string;
  sinPedido?: SinPedidoMonday[];
  puedeEscribir?: boolean;
  /** Los entregados, rechazados y «A verificar» cerrados (21 dic 2026, velocidad): llegan después de la página; mientras, sus tarjetas dicen «…». */
  pedidosCerrados?: Promise<CerradosLogistica>;
}) {
  const [cerrados, setCerrados] = useState<CerradosLogistica | null>(null);
  const cargandoCerrados = !!pedidosCerrados && !cerrados;
  // Los abiertos y los cerrados juntos (sin repetir: si un pedido viene en los dos, vale el de los abiertos), lo más viejo arriba como antes.
  const pedidos = useMemo(() => {
    if (!cerrados?.pedidos.length) return abiertos;
    const vistos = new Set(abiertos.map((p) => p.id));
    return [...abiertos, ...cerrados.pedidos.filter((p) => !vistos.has(p.id))].sort((a, b) => a.creado.localeCompare(b.creado));
  }, [abiertos, cerrados]);
  const router = useRouter();
  const [vista, setVista] = useState<Vista>("preparar_hoy");
  // Filtro por estado de la guía (o de Monday), dentro de la tarjeta elegida (1 dic 2026).
  const [estadoGuia, setEstadoGuia] = useState<string>("");
  const [abierto, setAbierto] = useState<string | null>(null);
  const [orden, setOrden] = useState<string[]>([]);
  const multiTienda = Object.keys(tiendas).length > 1;

  const grupos = useMemo(() => {
    // Los que el equipo etiquetó ANULADO/VERIFICADO (o Cancelado) no se preparan ni van en ruta: aparte, salvo que Monday o Servientrega registren la entrega.
    // Gestionados (12 dic 2026): los que una persona marcó, o que ya traen una etiqueta de motivo MOT-…, salen de todas las listas de pendientes.
    const pendientes = pedidos.filter((p) => !p.gestion);
    const abiertos = pendientes.filter((p) => {
      const e = etapaConEntrega(p.estado, p.entrega);
      return e === "por_preparar" || e === "en_ruta";
    });
    const anulados = abiertos.filter((p) => anuladoPorEtiqueta(p.etiquetas));
    const vigentes = abiertos.filter((p) => !anuladoPorEtiqueta(p.etiquetas));
    const porPreparar = vigentes.filter((p) => etapaLogistica(p.estado) === "por_preparar");
    const enRuta = vigentes.filter((p) => etapaConEntrega(p.estado, p.entrega) === "en_ruta");
    return {
      preparar_hoy: porPreparar.filter((p) => listoParaPreparar(p.programado, p.provincia, hoy)),
      preparar_despues: porPreparar.filter((p) => !listoParaPreparar(p.programado, p.provincia, hoy)).sort((a, b) => a.programado!.fecha.localeCompare(b.programado!.fecha)),
      en_ruta: enRuta,
      novedad: enRuta.filter((p) => p.entrega?.novedad || (p.entrega?.visitas ?? 0) > 0),
      // Los más trabados primero.
      sin_movimiento: enRuta.filter((p) => diasSinMovimiento(p, hoy) >= DIAS_SIN_MOVIMIENTO).sort((a, b) => diasSinMovimiento(b, hoy) - diasSinMovimiento(a, hoy)),
      sin_transportista: enRuta.filter(sinTransportista),
      demorados: enRuta.filter((p) => diasDesde(diaPanama(p.creado), hoy) >= DIAS_DEMORA),
      // Los cerrados que llegan solo para verificarlos (pueden ser viejos) no cuentan en Entregados ni Rechazados.
      entregados: pedidos.filter((p) => etapaConEntrega(p.estado, p.entrega) === "entregado" && !p.aVerificar),
      devueltos: pendientes.filter((p) => etapaConEntrega(p.estado, p.entrega) === "devuelto" && !p.aVerificar),
      verificar: pendientes.filter((p) => !!p.aVerificar),
      anulados,
      sin_zona: vigentes.filter((p) => !p.provincia),
      gestionados: pedidos.filter((p) => !!p.gestion && etapaConEntrega(p.estado, p.entrega) !== "entregado"),
    } satisfies Record<Vista, PedidoFila[]>;
  }, [pedidos, hoy]);
  const zonas = (ps: PedidoFila[]) => {
    const n = (z: string | null) => ps.filter((p) => p.provincia === z).length;
    return `${num(n("Ciudad"))} ciudad · ${num(n("Interior"))} interior · ${num(n(null))} sin zona`;
  };
  const deLaVista = grupos[vista];
  const estados = useMemo(() => estadosDeGuia(deLaVista), [deLaVista]);
  const filas = useMemo(
    () => (estadoGuia ? deLaVista.filter((p) => ((p.entrega?.estado ?? "").replace(/\s+/g, " ").trim() || "Sin registro") === estadoGuia) : deLaVista),
    [deLaVista, estadoGuia],
  );
  const promedioCiudad = useMemo(() => entregaPromedio(grupos.entregados, "Ciudad"), [grupos.entregados]);
  const promedioInterior = useMemo(() => entregaPromedio(grupos.entregados, "Interior"), [grupos.entregados]);
  const hayMonday = pedidos.some((p) => p.entrega);
  const columnas = useMemo(() => columnasLogistica(hoy, multiTienda, puedeEscribir), [hoy, multiTienda, puedeEscribir]);
  const def = useMemo(() => ({ ...defPedidos(tiendas), clave: "tienda-logistica" }), [tiendas]);
  const contexto = useMemo(() => ({ codigoPais, tiendas }), [codigoPais, tiendas]);
  const alternar = (v: Vista) => {
    setEstadoGuia("");
    setVista((x) => (x === v ? "preparar_hoy" : v));
  };

  const marcarEnDireccion = useCallback((id: string | null) => {
    const u = new URL(window.location.href);
    if (id) u.searchParams.set("pedido", id);
    else u.searchParams.delete("pedido");
    window.history.replaceState(window.history.state, "", u.toString());
  }, []);
  const abrir = useCallback(
    (id: string) => {
      setAbierto(id);
      marcarEnDireccion(id);
    },
    [marcarEnDireccion],
  );

  const VACIO: Record<Vista, string> = {
    preparar_hoy: "No hay pedidos confirmados por preparar.",
    preparar_despues: "No hay pedidos programados para más adelante.",
    en_ruta: "No hay pedidos en ruta.",
    demorados: `Ningún pedido lleva ${DIAS_DEMORA} días o más en ruta.`,
    novedad: "Ningún pedido en ruta con visitas sin entregar.",
    sin_movimiento: `Ningún pedido en ruta lleva ${DIAS_SIN_MOVIMIENTO} días o más sin movimiento.`,
    sin_transportista: "Todos los pedidos en ruta tienen guía de Servientrega o registro en Monday.",
    entregados: "Ninguna entrega registrada en Monday para estos pedidos.",
    devueltos: "Ningún rechazo registrado en Monday para estos pedidos.",
    anulados: "Ningún pedido abierto con la etiqueta ANULADO/VERIFICADO.",
    sin_zona: "Todos los pedidos tienen zona.",
    gestionados: "Ningún pedido gestionado todavía: los que marques con «Gestionado» salen de las listas y quedan aquí.",
    verificar: sinPedido.length ? "Ningún pedido del sistema por verificar (abajo, lo de Monday sin pedido)." : "Nada por verificar: todo lo que dice Monday y Servientrega está asignado.",
  };

  return (
    <div className="flex flex-col gap-5">
      {pedidosCerrados && (
        <Suspense fallback={null}>
          <RecibirCerrados promesa={pedidosCerrados} alLlegar={setCerrados} />
        </Suspense>
      )}
      {cerrados?.error && (
        <p role="alert" className="m-0 rounded-lg border border-border bg-card px-4 py-2 text-sm text-destructive">
          {cerrados.error}
        </p>
      )}
      <TableroIndicadores etiqueta="Tablero de logística">
        <Indicador
          titulo="Por preparar"
          icono={InventarioIcon}
          color="ambar"
          punto={grupos.preparar_hoy.length ? "aviso" : undefined}
          valor={num(grupos.preparar_hoy.length)}
          detalle={grupos.preparar_hoy.length ? zonas(grupos.preparar_hoy) : "confirmados, para preparar en la mañana"}
          alPulsar={() => alternar("preparar_hoy")}
          activo={vista === "preparar_hoy"}
        />
        <Indicador
          titulo="Programados después"
          icono={CalendarioIcon}
          color="azul"
          valor={num(grupos.preparar_despues.length)}
          detalle="confirmados con fecha en la nota"
          alPulsar={() => alternar("preparar_despues")}
          activo={vista === "preparar_despues"}
        />
        <Indicador titulo="En ruta" icono={EnvioIcon} color="violeta" valor={num(grupos.en_ruta.length)} detalle={zonas(grupos.en_ruta)} alPulsar={() => alternar("en_ruta")} activo={vista === "en_ruta"} />
        <Indicador
          titulo="Con novedad"
          icono={AlertaIcon}
          color="ambar"
          punto={grupos.novedad.length ? "aviso" : undefined}
          valor={num(grupos.novedad.length)}
          detalle="visitas sin entregar (Servientrega)"
          alPulsar={() => alternar("novedad")}
          activo={vista === "novedad"}
        />
        <Indicador
          titulo={`Sin movimiento ${DIAS_SIN_MOVIMIENTO}+ días`}
          icono={AlertaIcon}
          color="rojo"
          punto={grupos.sin_movimiento.length ? "peligro" : undefined}
          valor={num(grupos.sin_movimiento.length)}
          detalle="desde el último registro de la guía o de Monday"
          alPulsar={() => alternar("sin_movimiento")}
          activo={vista === "sin_movimiento"}
        />
        <Indicador
          titulo="Sin transportista"
          icono={AlertaIcon}
          color="ambar"
          punto={grupos.sin_transportista.length ? "aviso" : undefined}
          valor={num(grupos.sin_transportista.length)}
          detalle="en ruta sin guía ni registro en Monday"
          alPulsar={() => alternar("sin_transportista")}
          activo={vista === "sin_transportista"}
        />
        <Indicador
          titulo="Entrega ciudad"
          icono={EnvioIcon}
          color="verde"
          valor={cargandoCerrados ? "…" : promedioCiudad.dias === null ? "—" : `${promedioCiudad.dias.toLocaleString("es-PA")} días`}
          detalle={promedioCiudad.pedidos ? `promedio desde que sale · ${num(promedioCiudad.pedidos)} entregados` : "sin entregas con fecha de salida"}
        />
        <Indicador
          titulo="Entrega interior"
          icono={EnvioIcon}
          color="verde"
          valor={cargandoCerrados ? "…" : promedioInterior.dias === null ? "—" : `${promedioInterior.dias.toLocaleString("es-PA")} días`}
          detalle={promedioInterior.pedidos ? `promedio desde que sale · ${num(promedioInterior.pedidos)} entregados` : "sin entregas con fecha de salida"}
        />
        <Indicador
          titulo={`En ruta ${DIAS_DEMORA}+ días`}
          icono={AlertaIcon}
          color="rojo"
          punto={grupos.demorados.length ? "peligro" : undefined}
          valor={num(grupos.demorados.length)}
          detalle="desde el pedido · Shopify no dice si se entregó"
          alPulsar={() => alternar("demorados")}
          activo={vista === "demorados"}
        />
        <Indicador
          titulo="Entregados"
          icono={CheckIcon}
          color="verde"
          valor={cargandoCerrados ? "…" : num(grupos.entregados.length)}
          detalle={hayMonday ? "últimos 7 días · Monday y Servientrega" : "llegan con Monday y SISCORE"}
          alPulsar={() => alternar("entregados")}
          activo={vista === "entregados"}
        />
        <Indicador
          titulo="Rechazados"
          icono={CerrarIcon}
          color="rojo"
          valor={cargandoCerrados ? "…" : num(grupos.devueltos.length)}
          detalle={hayMonday ? "rechazados y devueltos: cancelar o contactar" : "llegan con Monday y SISCORE"}
          alPulsar={() => alternar("devueltos")}
          activo={vista === "devueltos"}
        />
        <Indicador
          titulo="Anulados"
          icono={CerrarIcon}
          color="ambar"
          valor={num(grupos.anulados.length)}
          detalle="ANULADO/VERIFICADO: no se preparan, por cancelar"
          alPulsar={() => alternar("anulados")}
          activo={vista === "anulados"}
        />
        <Indicador
          titulo="A verificar"
          icono={AlertaIcon}
          color="rojo"
          punto={grupos.verificar.length + sinPedido.length ? "peligro" : undefined}
          valor={cargandoCerrados ? "…" : num(grupos.verificar.length + sinPedido.length)}
          detalle={cargandoCerrados ? "cargando los cerrados…" : `${num(grupos.verificar.length)} pedidos · ${num(sinPedido.length)} de Monday o SISCORE sin pedido`}
          alPulsar={() => alternar("verificar")}
          activo={vista === "verificar"}
        />
        <Indicador
          titulo="Sin zona"
          icono={AlertaIcon}
          color="ambar"
          valor={num(grupos.sin_zona.length)}
          detalle="sin etiqueta CIUDAD ni INTERIOR"
          alPulsar={() => alternar("sin_zona")}
          activo={vista === "sin_zona"}
        />
        <Indicador
          titulo="Gestionados"
          icono={CheckIcon}
          color="verde"
          valor={cargandoCerrados ? "…" : num(grupos.gestionados.length)}
          detalle="ya atendidos: salen de las listas de pendientes"
          alPulsar={() => alternar("gestionados")}
          activo={vista === "gestionados"}
        />
      </TableroIndicadores>

      <p role="note" className="m-0 rounded-lg border border-primario/30 bg-primario-suave px-4 py-2 text-xs">
        Shopify no trae la guía, la fecha de despacho ni si el pedido se entregó: lo de ciudad se completa con Monday (entregado, rechazado y el
        repartidor); lo de interior, con la guía de Servientrega leída de SISCORE («Actualizar Servientrega»: estado, visitas sin entregar y
        devoluciones). «Días» se cuenta desde el pedido y «Sin mov.», desde el último registro de la guía o de Monday. La zona y la transportista salen de la
        etiqueta (CIUDAD, INTERIOR/SERVIENTREGA) y la fecha programada, de la nota del pedido. Los etiquetados ANULADO/VERIFICADO (o Cancelado) no se
        preparan: van aparte en «Anulados» (mal etiquetados, dirección por mejorar, sin stock o reprogramados) y no cuentan en ruta. Cuando un pedido ya se
        atendió (cancelado, rechazado, que no salió…) se marca «Gestionado» en la columna Gestión: sale de las listas de pendientes y queda en «Gestionados»;
        si Monday o Servientrega lo cambian después, vuelve a la lista. Un pedido con etiqueta de motivo MOT-… cuenta como gestionado solo.
      </p>

      {vista === "verificar" && (
        <p role="note" className="m-0 rounded-lg border border-primario/30 bg-primario-suave px-4 py-2 text-xs">
          Lo que Monday y Servientrega dicen se asigna solo en cada lectura. Aquí queda lo que no se pudo asignar y hay que averiguar por qué: pedidos en
          camino sin ningún registro, pedidos cerrados que Monday o Servientrega contradicen (el motivo sale en la columna Logística) y filas de Monday
          que no tienen pedido en el sistema.
        </p>
      )}

      {estados.length > 1 && (
        <label className="-mb-2 flex flex-wrap items-center gap-2 text-xs font-medium text-muted-foreground">
          Estado de la guía
          <select value={estadoGuia} onChange={(e) => setEstadoGuia(e.target.value)} className={`${fieldClassSm} w-72 font-normal text-foreground`}>
            <option value="">Todos ({num(deLaVista.length)})</option>
            {estados.map((e) => (
              <option key={e.estado} value={e.estado}>
                {e.estado} ({num(e.n)})
              </option>
            ))}
          </select>
        </label>
      )}

      <TablaDatos
        def={def}
        filas={filas}
        columnas={columnas}
        contexto={contexto}
        iconos={ICONOS}
        nombre={NOMBRE}
        claveFila={(p) => p.id}
        formatearTotal={(n) => formatearMoneda(n, codigoPais)}
        abrirFila={{
          etiqueta: (p) => `Abrir el pedido ${p.numero}`,
          alAbrir: (p, ids) => {
            if (!p.productosLista) return router.push(`/tienda-pedidos/${p.id}`);
            setOrden(ids);
            abrir(p.id);
          },
        }}
        ariaLabel="Pedidos de logística"
        anchoMinimo="64rem"
        aspecto="lista"
        asaColumnas
        encabezadoMayusculas
        vacio={cargandoCerrados && ["entregados", "devueltos", "verificar", "gestionados"].includes(vista) ? "Cargando los pedidos cerrados…" : VACIO[vista]}
      />

      {vista === "verificar" && sinPedido.length > 0 && (
        <section aria-label="Filas de Monday y guías de SISCORE sin pedido" className="flex flex-col gap-2">
          <h3 className="m-0 text-sm font-semibold">En Monday o SISCORE sin pedido en el sistema ({num(sinPedido.length)})</h3>
          <p className="m-0 text-xs text-muted-foreground">Un número mal escrito en Monday o en la factura de la guía, o un pedido que no entró al sistema: buscarlo en Shopify o corregirlo. Una guía de Servientrega suelta nunca se une sola al pedido: si el cobro y la fecha coinciden con un pedido sin guía, se sugiere en la nota.</p>
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full min-w-[40rem] text-sm">
              <thead className="bg-muted text-left text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Pedido (Monday o factura)</th>
                  <th className="px-3 py-2 font-medium">Tablero</th>
                  <th className="px-3 py-2 font-medium">Estado</th>
                  <th className="px-3 py-2 font-medium">Repartidor</th>
                  <th className="px-3 py-2 font-medium">Nota</th>
                  <th className="px-3 py-2 font-medium">Actualizado</th>
                </tr>
              </thead>
              <tbody>
                {sinPedido.map((f) => (
                  <tr key={`${f.tablero}-${f.guia ?? ""}-${f.numero}`} className="border-t border-border">
                    <td className="px-3 py-2 font-medium tabular-nums">{f.numero}</td>
                    <td className="px-3 py-2">{f.tablero}</td>
                    <td className="px-3 py-2">{f.estado}</td>
                    <td className="px-3 py-2">{f.repartidor ?? "—"}</td>
                    <td className="px-3 py-2 text-muted-foreground">{f.nota ?? "—"}</td>
                    <td className="px-3 py-2 tabular-nums whitespace-nowrap">{f.fecha ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <FichaPedido
        id={abierto}
        orden={orden.length ? orden : filas.map((p) => p.id)}
        alCerrar={() => {
          setAbierto(null);
          marcarEnDireccion(null);
        }}
        alIr={abrir}
      />
    </div>
  );
}

const num = (n: number) => n.toLocaleString("es-PA");
