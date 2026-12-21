import { SIN_VALOR, type DefTabla } from "@/lib/tabla/motor";
import { ETIQUETA_ESTADO_PAGO } from "@/lib/dropi/pedidos-dinero";
import { INFO_ALERTA } from "@/lib/dropi/seguimiento-guias";
import type { FilaPedido } from "./tabla-pedidos";

/** Un pedido entregado es un estado terminal: el texto llega de Dropi ("ENTREGADO"), por eso se reconoce por regla. */
const esEntregado = (estado: string) => estado.toUpperCase().includes("ENTREGAD");

/** Cómo se filtra, agrupa y oculta lo entregado en la tabla de pedidos de Dropi. */
export const DEF_PEDIDOS: DefTabla<FilaPedido> = {
  clave: "pedidos-dropi",
  campos: [
    {
      id: "estado",
      etiqueta: "Estado",
      tipo: "seleccion",
      valores: (p) => [p.estado],
      agrupable: true,
    },
    {
      id: "producto",
      etiqueta: "Producto",
      tipo: "seleccion",
      valores: (p) => [p.producto ?? SIN_VALOR],
      etiquetaSinValor: "Sin producto",
      agrupable: true,
    },
    {
      id: "alerta",
      etiqueta: "Alerta",
      tipo: "seleccion",
      valores: (p) => [p.alerta ? (INFO_ALERTA.get(p.alerta)?.titulo ?? p.alerta) : "Sin alerta"],
      agrupable: true,
    },
    {
      id: "transportadora",
      etiqueta: "Transportadora",
      tipo: "seleccion",
      valores: (p) => [p.transportadora ?? SIN_VALOR],
      etiquetaSinValor: "Sin transportadora",
      agrupable: true,
    },
    {
      id: "pago",
      etiqueta: "Pago",
      tipo: "seleccion",
      valores: (p) => [ETIQUETA_ESTADO_PAGO[p.estadoPago]],
      agrupable: true,
    },
    { id: "orden", etiqueta: "Orden", tipo: "texto", valor: (p) => p.referencia },
    { id: "fecha", etiqueta: "Fecha", tipo: "fecha", valor: (p) => p.fecha },
    { id: "cantidad", etiqueta: "Unidades", tipo: "numero", valor: (p) => p.unidades },
    { id: "monto", etiqueta: "Monto", tipo: "numero", valor: (p) => p.monto },
  ],
  // Es un reporte de un período: por defecto se ve todo, y el botón permite esconder lo ya entregado.
  cerrados: {
    etiqueta: "Entregados",
    esCerrado: (p) => esEntregado(p.estado),
    campoEstado: "estado",
    valoresCerrados: esEntregado,
    ocultosPorDefecto: false,
  },
  total: (p) => p.monto,
};
