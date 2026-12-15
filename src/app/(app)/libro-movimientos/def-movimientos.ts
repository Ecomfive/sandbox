import type { DefTabla } from "@/lib/tabla/motor";
import { textoParaBuscarMonto } from "@/lib/tabla/buscar-monto";

export interface FilaMovimiento {
  id: string;
  fecha: string | null;
  tienda: string;
  tipo: string;
  seccion: string;
  descripcion: string;
  cuenta: string;
  eerr: "Sí" | "No";
  flujo: "Sí" | "No";
  monto: number;
  estado: "Clasificado" | "Sin tienda" | "Sin tipo" | "Anulado";
  /** El proveedor canónico (catálogo de proveedores) o «Sin proveedor». */
  proveedor: string;
  /** «Atípico» si el monto pasa de 3 veces la mediana de su tipo; si no, «Normal». */
  revision: "Atípico" | "Normal";
  origen: string;
  /** Para la ficha (no son columnas). */
  periodo: string;
  fechaPago: string | null;
  fechaServicio: string | null;
  unidadId: string;
  tipoId: string | null;
  cuentaId: string | null;
  editado: boolean;
  facturaNumero: string | null;
  ruc: string | null;
  anulado: boolean;
  anuladoMotivo: string | null;
  atipico: { veces: number; mediana: number } | null;
  /** Compra de un bien de uso (marcada así o del tipo «Alta Bien de Uso»): la ficha ofrece su bien. */
  esBien: boolean;
  /** ITBMS del documento (vacío = no cargado). */
  itbms: number | null;
  /** Nota de Finanzas (migración 0986; no sale en el libro del contador). */
  notaInterna: string | null;
  /** «Repetida» si otro movimiento vivo tiene la misma factura del mismo proveedor. */
  factura: "Repetida" | "Única" | "Sin factura";
  /** Los otros movimientos con la misma factura. */
  facturaRepetida: { id: string; periodo: string; monto: number }[];
}

const seleccion = <K extends keyof FilaMovimiento>(id: K, etiqueta: string, agrupable = true) => ({
  id,
  etiqueta,
  tipo: "seleccion" as const,
  valores: (m: FilaMovimiento) => [String(m[id])],
  agrupable,
});

/** Movimientos de un mes del libro: se filtran y agrupan por tienda, tipo, cuenta y estado; por grupo se suma el monto. */
export const DEF_MOVIMIENTOS: DefTabla<FilaMovimiento> = {
  clave: "libro-movimientos",
  campos: [
    seleccion("estado", "Estado"),
    seleccion("tienda", "Tienda"),
    seleccion("proveedor", "Proveedor"),
    seleccion("revision", "Monto"),
    seleccion("factura", "Factura"),
    seleccion("seccion", "Sección del EERR"),
    seleccion("tipo", "Tipo"),
    seleccion("cuenta", "Forma de pago"),
    seleccion("eerr", "Entra al EERR"),
    seleccion("flujo", "Entra al flujo"),
    { id: "descripcion", etiqueta: "Descripción", tipo: "texto", valor: (m) => m.descripcion },
    { id: "monto", etiqueta: "Monto", tipo: "numero", valor: (m) => m.monto },
    // La lupa busca texto: el monto escrito de varias formas («150.25», «150,25», «1,500.25») para encontrarlo por monto.
    { id: "montoBuscar", etiqueta: "Monto (búsqueda)", tipo: "texto", sinCsv: true, soloBusqueda: true, valor: (m) => textoParaBuscarMonto(m.monto) },
    { id: "fecha", etiqueta: "Fecha de pago", tipo: "fecha", valor: (m) => m.fecha ?? "" },
    seleccion("origen", "Archivo", false),
  ],
  // Los anulados no salen en el listado (15 dic 2026, pedido de María José): se ven con el botón «Anulados».
  cerrados: {
    etiqueta: "Anulados",
    esCerrado: (m) => m.anulado,
    campoEstado: "estado",
    valoresCerrados: ["Anulado"],
    ocultosPorDefecto: true,
    exclusivo: true,
  },
  total: (m) => m.monto,
};

export const ETIQUETA_SECCION: Record<string, string> = {
  ingresos: "Ingresos",
  costo_ventas: "Costo de ventas",
  administracion: "Administración",
  marketing: "Marketing",
  depreciacion: "Depreciación",
  finanzas: "Finanzas",
  otros: "Otros",
  impuesto_ganancias: "Impuesto a las ganancias",
  informacion: "Información",
  patrimonial: "Patrimonial",
  pago_tdc: "Pago de tarjeta",
  sin_clasificar: "Sin clasificar",
};
