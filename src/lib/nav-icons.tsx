import { NominaIcon } from "@/app/(app)/nomina/icono-nomina";
import { FlujoCajaIcon, UtilidadesIcon } from "@/components/finanzas/iconos";
import { PresupuestoIcon } from "@/components/finanzas/icono-presupuesto";
import { ProyeccionCajaIcon } from "@/components/finanzas/icono-proyeccion";
import { TesoreriaIcon } from "@/components/finanzas/icono-tesoreria";
import { CapitalRiesgoIcon } from "@/components/finanzas/icono-capital-riesgo";
import { VentasTiendasIcon } from "@/app/(app)/ventas-tiendas/icono-ventas";
import { DeliverysIcon } from "@/app/(app)/deliverys/icono-deliverys";
import { ConciliacionBancariaIcon } from "@/app/(app)/conciliacion-bancaria/icono-conciliacion";
import { RentabilidadIcon } from "@/app/(app)/rentabilidad/icono-rentabilidad";
import { CierreMesIcon } from "@/app/(app)/cierre-mes/icono-cierre";
import { ClientesMarketingIcon } from "@/app/(app)/clientes-marketing/icono-clientes-marketing";
import type { SVGProps } from "react";

function Icon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    />
  );
}

export function DashboardIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M4 12L12 4l8 8" />
      <path d="M6 10v9a1 1 0 0 0 1 1h3v-6h4v6h3a1 1 0 0 0 1-1v-9" />
    </Icon>
  );
}

export function ProveeduriaIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M3 8l9-4 9 4-9 4-9-4Z" />
      <path d="M3 8v8l9 4 9-4V8" />
      <path d="M12 12v8" />
    </Icon>
  );
}

export function TiendaIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M4 9V5a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v4" />
      <path d="M3 9h18l-1 3a2 2 0 0 1-2 1.5H6A2 2 0 0 1 4 12L3 9Z" />
      <path d="M5 13.5V19a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-5.5" />
      <path d="M10 20v-4h4v4" />
    </Icon>
  );
}

export function CatalogoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M20.6 12.5l-8.1 8.1a2 2 0 0 1-2.8 0l-6.3-6.3a2 2 0 0 1 0-2.8l8.1-8.1a2 2 0 0 1 1.4-.6h5.7a2 2 0 0 1 2 2v5.7a2 2 0 0 1-.6 1.4Z" />
      <circle cx="15.5" cy="8.5" r="1.5" />
    </Icon>
  );
}

export function RecursosHumanosIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
      <path d="M16 4.5a3.5 3.5 0 0 1 0 7" />
      <path d="M15 13.5a6.5 6.5 0 0 1 6.5 6.5" />
    </Icon>
  );
}

/** Carrito de compras: el módulo "Compras" (distinto de la bolsa de "Gestión de Tiendas"). */
export function ComprasIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <circle cx="9" cy="20" r="1" />
      <circle cx="18" cy="20" r="1" />
      <path d="M3 4h2l2.4 12.2a2 2 0 0 0 2 1.8h7.2a2 2 0 0 0 2-1.6L20.5 8H6" />
    </Icon>
  );
}

/** Caja abierta: el «Portal del proveedor» (lo que el proveedor cotiza y envía). */
export function ProveedorIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M3 8.5 12 4l9 4.5v7L12 20l-9-4.5v-7Z" />
      <path d="M3 8.5 12 13l9-4.5" />
      <path d="M12 13v7" />
    </Icon>
  );
}

/** Bolsa de compras: la sección "Gestión de Tiendas" (distinta del ícono de vitrina de "Tiendas"). */
export function GestionTiendasIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M9 8V6a3 3 0 0 1 6 0v2" />
      <path d="M6 8h12l1 12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1L6 8Z" />
    </Icon>
  );
}

/** Nave con techo a dos aguas y una franja de carga: la sección "Sistema WMS" (bodega/almacén). */
export function WmsIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M3 10.5 12 4l9 6.5" />
      <path d="M5 10v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V10" />
      <path d="M9 11h6" />
      <path d="M9 21v-5.5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1V21" />
    </Icon>
  );
}

export function AlertaIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </Icon>
  );
}

export function ProductoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M12.5 3H6a2 2 0 0 0-2 2v6.5a2 2 0 0 0 .59 1.41l9.5 9.5a2 2 0 0 0 2.82 0l6.5-6.5a2 2 0 0 0 0-2.82l-9.5-9.5A2 2 0 0 0 12.5 3Z" />
      <circle cx="8.5" cy="8.5" r="1.5" />
    </Icon>
  );
}

export function WalletIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M4 7a2 2 0 0 1 2-2h11a1 1 0 0 1 1 1v2" />
      <rect x="3" y="7" width="18" height="13" rx="2" />
      <path d="M16 13.5h3" />
    </Icon>
  );
}

export function ExtractoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M7 3h7l4 4v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" />
      <path d="M14 3v4h4" />
      <path d="M9 13h6M9 17h6" />
    </Icon>
  );
}

/** Recibo: Facturas del equipo. */
export function FacturasEquipoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z" />
      <path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8" />
      <path d="M12 17.5v-11" />
    </IconoLucide>
  );
}

/** Laptop: Bienes de uso (activo fijo y su depreciación). */
export function BienesUsoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <path d="M18 5a2 2 0 0 1 2 2v8.526a2 2 0 0 0 .212.897l1.068 2.127a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45l1.068-2.127A2 2 0 0 0 4 15.526V7a2 2 0 0 1 2-2z" />
      <path d="M20.054 15.987H3.946" />
    </IconoLucide>
  );
}

/** Balanza: Balance general (activo contra pasivo y patrimonio). */
export function BalanceIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z" />
      <path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z" />
      <path d="M7 21h10" />
      <path d="M12 3v18" />
      <path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2" />
    </IconoLucide>
  );
}

/** Velocímetro: Panel financiero (la vista de CFO). */
export function PanelFinancieroIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <path d="m12 14 4-4" />
      <path d="M3.34 19a10 10 0 1 1 17.32 0" />
    </IconoLucide>
  );
}

export function ResultadosIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M4 20h16" />
      <path d="M7 16v-4M12 16V8M17 16v-7" />
      <path d="m6 7 5-3 4 2 4-3" />
    </Icon>
  );
}

export function GastoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M6 3h12v17l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5-2 1.5V3Z" />
      <path d="M9 8h6M9 12h6" />
    </Icon>
  );
}

export function ConciliacionIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M12 3v18" />
      <path d="M5 7h14" />
      <path d="M5 7l-3 6a3.5 3.5 0 0 0 7 0l-3-6Z" />
      <path d="M19 7l-3 6a3.5 3.5 0 0 0 7 0l-3-6Z" />
    </Icon>
  );
}

export function InventarioIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <rect x="4" y="10" width="7" height="7" rx="1" />
      <rect x="13" y="10" width="7" height="7" rx="1" />
      <rect x="8.5" y="3" width="7" height="7" rx="1" />
    </Icon>
  );
}

export function PedidoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M6 8h12l-1 12a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L6 8Z" />
      <path d="M9 8V6a3 3 0 0 1 6 0v2" />
    </Icon>
  );
}

export function DropshipperIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <circle cx="8" cy="8" r="3" />
      <circle cx="16" cy="8" r="3" />
      <path d="M2.5 20a5.5 5.5 0 0 1 11 0" />
      <path d="M10.5 20a5.5 5.5 0 0 1 11 0" />
    </Icon>
  );
}

export function InteligenciaIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M4 19h16" />
      <path d="M7 19v-6M12 19V6M17 19v-9" />
    </Icon>
  );
}

export function ChevronRightIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M9 6l6 6-6 6" />
    </Icon>
  );
}

export function ActualizarIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M3 12a9 9 0 0 1 15.5-6.36L21 8" />
      <path d="M21 3v5h-5" />
      <path d="M21 12a9 9 0 0 1-15.5 6.36L3 16" />
      <path d="M3 21v-5h5" />
    </Icon>
  );
}

export function ColumnasIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16M15 4v16" />
    </Icon>
  );
}

export function MasIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M12 5v14M5 12h14" />
    </Icon>
  );
}

export function CerrarIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M18 6L6 18M6 6l12 12" />
    </Icon>
  );
}

export function PersonaIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5 20c0-3.3 3.1-6 7-6s7 2.7 7 6" />
    </Icon>
  );
}

export function PrioridadIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M5 3v18" />
      <path d="M5 4h11l-2.5 3.5L16 11H5" />
    </Icon>
  );
}

export function EtiquetaIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M12.59 3.41 21 12l-8.41 8.59a2 2 0 0 1-2.83 0L3 13.83V6a2.5 2.5 0 0 1 2.5-2.5H10a2 2 0 0 1 1.41.41Z" />
      <circle cx="7.5" cy="7.5" r="1" />
    </Icon>
  );
}

export function AgruparIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M4 6h16M4 12h11M4 18h6" />
    </Icon>
  );
}

/** Dos personas: quiénes tienen acceso (sin "+", porque el botón solo lista, no invita). */
export function AccesosIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
      <path d="M16 4.6a3.5 3.5 0 0 1 0 6.8" />
      <path d="M18 14.2a6.5 6.5 0 0 1 3.5 5.8" />
    </Icon>
  );
}

export function FlechaIzquierdaIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M19 12H5M11 6l-6 6 6 6" />
    </Icon>
  );
}

export function FlechaArribaIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M12 19V5M6 11l6-6 6 6" />
    </Icon>
  );
}

export function FlechaAbajoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M12 5v14M6 13l6 6 6-6" />
    </Icon>
  );
}

/** Dos flechas opuestas: pasar algo de un lugar a otro (transferencia entre bodegas). */
export function TransferirIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4" />
    </Icon>
  );
}

export function CheckIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </Icon>
  );
}

/** Una caja con visto: el stock de un producto se contó y está al día (etiqueta «Stock actualizado»). */
export function StockActualizadoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M16 16l2 2 4-4" />
      <path d="M21 10V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l2-1.14" />
      <path d="M3.3 7 12 12l8.7-5" />
      <path d="M12 22V12" />
    </Icon>
  );
}

/** Casilla con visto: las tareas de un producto (Gestión de IDs Dropi). */
export function TareasIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <rect x="4" y="4" width="16" height="16" rx="3.5" />
      <path d="M8.5 12.2l2.4 2.4 4.6-4.8" />
    </Icon>
  );
}

/** Círculo con visto: "retiros cerrados". */
export function CerradoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12.5l3 3 5-6" />
    </Icon>
  );
}

export function CalendarioIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M8 3v4M16 3v4M3 10h18" />
    </Icon>
  );
}

/** Envío (camión, como «truck» de Lucide). */
export function EnvioIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2" />
      <path d="M15 18H9" />
      <path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.62l-3.48-4.35A1 1 0 0 0 17.52 8H14" />
      <circle cx="17" cy="18" r="2" />
      <circle cx="7" cy="18" r="2" />
    </Icon>
  );
}

/** Un código de barras: Despacho, el pistoleo de pedidos (22 dic 2026). */
export function PistolaIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2" />
      <path d="M7 8v8M10 8v8M13 8v8M17 8v8" />
    </Icon>
  );
}

/** Un barco con contenedores: Llegadas a puerto (20 nov 2026). */
export function BarcoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M2 21c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1 .6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1" />
      <path d="M19.38 20A11.6 11.6 0 0 0 21 14l-9-4-9 4c0 2.9.94 5.34 2.81 7.76" />
      <path d="M19 13V7a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v6" />
      <path d="M12 10v4" />
      <path d="M12 2v3" />
    </Icon>
  );
}

export function FiltroIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M3 5h18l-7 8.5V19l-4 2v-7.5L3 5Z" />
    </Icon>
  );
}

export function BuscarIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <circle cx="11" cy="11" r="7" />
      <path d="M21 21l-4.3-4.3" />
    </Icon>
  );
}

export function EstadoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="4" />
    </Icon>
  );
}

export function DescargarIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M12 4v11" />
      <path d="M7 11l5 5 5-5" />
      <path d="M5 20h14" />
    </Icon>
  );
}

export function ConfiguracionIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1.08-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1.08 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
    </Icon>
  );
}

/** Ícono de "arrastrar" (seis puntos), para asas de reordenar en listas. */
export function ArrastrarIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false" {...props}>
      <circle cx="9" cy="6" r="1.4" />
      <circle cx="9" cy="12" r="1.4" />
      <circle cx="9" cy="18" r="1.4" />
      <circle cx="15" cy="6" r="1.4" />
      <circle cx="15" cy="12" r="1.4" />
      <circle cx="15" cy="18" r="1.4" />
    </svg>
  );
}

/** Un globo de chat: la bandeja de WhatsApp del CRM. */
export function ChatIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-5.1A8 8 0 1 1 21 12Z" />
    </Icon>
  );
}

/** Un teléfono: las llamadas a clientes (Zadarma). */
export function TelefonoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z" />
    </Icon>
  );
}

/** Un sobre cerrado con un punto: «marcar como no leído» (distinto del globo de chat, que es el de WhatsApp interno). */
export function NoLeidoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <rect x="2" y="7" width="15" height="12" rx="2" />
      <path d="m3 9 6.5 4.2L16 9" />
      <circle cx="19" cy="5" r="2.6" fill="currentColor" stroke="none" />
    </Icon>
  );
}

export function NotificacionesIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M6 8a6 6 0 0 1 12 0c0 4 1.5 5.5 2 6H4c.5-.5 2-2 2-6Z" />
      <path d="M10 20a2 2 0 0 0 4 0" />
    </Icon>
  );
}

export function EstrellaIcon({ filled, ...props }: SVGProps<SVGSVGElement> & { filled?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      fill={filled ? "currentColor" : "none"}
      {...props}
    >
      <path d="m12 3 2.6 5.6 6.1.6-4.6 4.1 1.3 6-5.4-3.1L6.6 19.3l1.3-6-4.6-4.1 6.1-.6L12 3Z" />
    </svg>
  );
}

export function LapizIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </Icon>
  );
}

export function PapeleraIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M4 7h16" />
      <path d="M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" />
      <path d="M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13" />
      <path d="M10 11v6M14 11v6" />
    </Icon>
  );
}

/** Archivar: una caja con tapa (guardar sin borrar). */
export function ArchivarIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <rect x="3" y="4" width="18" height="4" rx="1" />
      <path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8" />
      <path d="M10 12h4" />
    </Icon>
  );
}

/** Pausar: dos barras dentro de un círculo, para «Pausar por falta de stock» (archivada en Dropi mientras se repone). */
export function PausaIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M10 9v6M14 9v6" />
    </Icon>
  );
}

/** Reactivar: un triángulo de «seguir» dentro de un círculo, para sacar de Archivados una publicación pausada. */
export function ReactivarIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M10 8.5v7l5.5-3.5z" />
    </Icon>
  );
}

/** Deshacer: una flecha curva que vuelve hacia atrás. */
export function DeshacerIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M9 14 4 9l5-5" />
      <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
    </Icon>
  );
}

/** Apagar: el símbolo de encendido (un círculo abierto con una raya arriba), para «Apagar en Dropi»; distinto del de archivar. */
export function ApagarIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M12 3v8" />
      <path d="M7.4 6.6a8 8 0 1 0 9.2 0" />
    </Icon>
  );
}

/** Marcador: vistas guardadas de una tabla. */
export function VistasIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M6 4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4-6 4V4Z" />
    </Icon>
  );
}

/** Dos eslabones: copiar el enlace a lo que se ve. */
export function EnlaceIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1" />
      <path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1" />
    </Icon>
  );
}

export function CopiarIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V6a2 2 0 0 1 2-2h9" />
    </Icon>
  );
}

/** Dos flechas cruzadas: acción de "conciliar" un retiro (ir a la ficha a cerrarlo/consolidarlo). */
export function ConciliarIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <polyline points="16 3 21 3 21 8" />
      <line x1="4" y1="20" x2="21" y2="3" />
      <polyline points="21 16 21 21 16 21" />
      <line x1="15" y1="15" x2="21" y2="21" />
      <line x1="4" y1="4" x2="9" y2="9" />
    </Icon>
  );
}

/** Un documento con la esquina doblada y un clip al costado: adjuntar un archivo (el soporte de una conciliación). */
export function AdjuntoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M10.5 4.5H15.5L20 9v10.5a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V13.5" />
      <path d="M15.5 4.5V8a1 1 0 0 0 1 1H20" />
      <path d="M7.25 9.5V5.25a1.875 1.875 0 0 0-3.75 0V9.5a1.875 1.875 0 0 0 3.75 0" />
      <path d="M5.375 6.75v2.5" />
    </Icon>
  );
}

/** Un reloj con una flecha que da la vuelta: el historial de actividad de una ficha. */
export function HistorialIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M4 12a8 8 0 1 0 2.5-5.8" />
      <path d="M4 4v4h4" />
      <path d="M12 8v4l3 2" />
    </Icon>
  );
}

/** Un tubo de ensayo: el módulo de Productos Test. */
export function TestIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M9 3h6" />
      <path d="M10 3v6.5L5.5 17a2 2 0 0 0 1.7 3h9.6a2 2 0 0 0 1.7-3L14 9.5V3" />
      <path d="M7.5 14h9" />
    </Icon>
  );
}

/*
 * Íconos del riel del menú: los mismos de Mi Reto Digital (Lucide, trazo de 1,75) para que los dos sistemas se vean
 * iguales al integrarlos.
 */
function IconoLucide({ children, relleno, ...props }: SVGProps<SVGSVGElement> & { relleno?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill={relleno ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

/** Barras: Desempeño. */
export function DesempenoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <path d="M3 3v16a2 2 0 0 0 2 2h16" />
      <path d="M18 17V9" />
      <path d="M13 17V5" />
      <path d="M8 17v-3" />
    </IconoLucide>
  );
}

/** Estrella llena: Favoritos. */
export function FavoritosIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide relleno {...props}>
      <path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z" />
    </IconoLucide>
  );
}

/** Matraz: Testing Lab (de dónde salen los productos hasta el resultado de su test). */
export function TestingLabIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <path d="M14 2v6a2 2 0 0 0 .245.96l5.51 10.08A2 2 0 0 1 18 22H6a2 2 0 0 1-1.755-2.96l5.51-10.08A2 2 0 0 0 10 8V2" />
      <path d="M6.453 15h11.094" />
      <path d="M8.5 2h7" />
    </IconoLucide>
  );
}

/** Megáfono: Marketing y ventas. */
export function MarketingIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <path d="M11 6a13 13 0 0 0 8.4-2.8A1 1 0 0 1 21 4v12a1 1 0 0 1-1.6.8A13 13 0 0 0 11 14H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z" />
      <path d="M6 14a12 12 0 0 0 2.4 7.2 2 2 0 0 0 3.2-2.4A8 8 0 0 1 10 14" />
      <path d="M8 6v8" />
    </IconoLucide>
  );
}

/** Apretón de manos: Clientes (los dropshippers y, después, los clientes de las tiendas). */
export function ClientesIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <path d="m11 17 2 2a1 1 0 1 0 3-3" />
      <path d="m14 14 2.5 2.5a1 1 0 1 0 3-3l-3.88-3.88a3 3 0 0 0-4.24 0l-.88.88a1 1 0 1 1-3-3l2.81-2.81a5.79 5.79 0 0 1 7.06-.87l.47.28a2 2 0 0 0 1.42.25L21 4" />
      <path d="m21 3 1 11h-2" />
      <path d="M3 3 2 14l6.5 6.5a1 1 0 1 0 3-3" />
      <path d="M3 4h8" />
    </IconoLucide>
  );
}

/** Microscopio: Investigación (inteligencia competitiva). */
export function InvestigacionIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <path d="M6 18h8" />
      <path d="M3 22h18" />
      <path d="M14 22a7 7 0 1 0 0-14h-1" />
      <path d="M9 14h2" />
      <path d="M9 12a2 2 0 0 1-2-2V6h6v4a2 2 0 0 1-2 2Z" />
      <path d="M12 6V3a1 1 0 0 0-1-1H9a1 1 0 0 0-1 1v3" />
    </IconoLucide>
  );
}

/** Portapapeles con lista: Operación. */
export function OperacionIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <rect width="8" height="4" x="8" y="2" rx="1" ry="1" />
      <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
      <path d="M12 11h4" />
      <path d="M12 16h4" />
      <path d="M8 11h.01" />
      <path d="M8 16h.01" />
    </IconoLucide>
  );
}

/** Edificio con columnas: Finanzas. */
export function FinanzasIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <path d="M10 18v-7" />
      <path d="M11.119 2.205a2 2 0 0 1 1.762 0l7.84 3.846A.5.5 0 0 1 20.5 7h-17a.5.5 0 0 1-.22-.949z" />
      <path d="M14 18v-7" />
      <path d="M18 18v-7" />
      <path d="M3 22h18" />
      <path d="M6 18v-7" />
    </IconoLucide>
  );
}

/** Personas: Equipo. */
export function EquipoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <path d="M16 3.128a4 4 0 0 1 0 7.744" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
      <circle cx="9" cy="7" r="4" />
    </IconoLucide>
  );
}

/** Campana: Avisos. */
export function AvisosIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <path d="M10.268 21a2 2 0 0 0 3.464 0" />
      <path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326" />
    </IconoLucide>
  );
}

/** Engranaje: Ajustes. */
export function AjustesIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915" />
      <circle cx="12" cy="12" r="3" />
    </IconoLucide>
  );
}

/** Círculo con signo de pregunta: el Centro de ayuda (glosario, guías, universidad y manuales). */
export function AyudaIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <circle cx="12" cy="12" r="10" />
      <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
      <path d="M12 17h.01" />
    </IconoLucide>
  );
}

/** Birrete: la Universidad del sistema (cursos por módulo). */
export function UniversidadIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <path d="M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z" />
      <path d="M22 10v6" />
      <path d="M6 12.5V16a6 3 0 0 0 12 0v-3.5" />
    </IconoLucide>
  );
}

/** Cabeza de orejas largas y ojos grandes: Baby Yoda, el cerebro de la operación (próximamente). */
export function BabyYodaIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <path d="M6.8 12c0-3.4 2.3-5.6 5.2-5.6s5.2 2.2 5.2 5.6c0 3.3-2.3 5.4-5.2 5.4S6.8 15.3 6.8 12z" />
      <path d="M7 10.4 1 9.6c.8 2.3 2.9 3.9 6.2 4.1" />
      <path d="m17 10.4 6-.8c-.8 2.3-2.9 3.9-6.2 4.1" />
      <circle cx="9.7" cy="12.2" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="14.3" cy="12.2" r="1.2" fill="currentColor" stroke="none" />
      <path d="M11.2 15c.5.4 1.1.4 1.6 0" />
      <path d="M7.5 20.5c1.2-1.2 2.7-1.9 4.5-1.9s3.3.7 4.5 1.9" />
    </IconoLucide>
  );
}

export const SECTION_ICONS: Record<string, (props: SVGProps<SVGSVGElement>) => React.JSX.Element> = {
  Desempeño: DesempenoIcon,
  Favoritos: FavoritosIcon,
  "Testing Lab": TestingLabIcon,
  Marketing: MarketingIcon,
  Clientes: ClientesIcon,
  Investigación: InvestigacionIcon,
  Operación: OperacionIcon,
  Finanzas: FinanzasIcon,
  Equipo: EquipoIcon,
};

/** Sol: «Hoy», la pantalla de inicio. */
export function HoyIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2" />
      <path d="M12 20v2" />
      <path d="m4.93 4.93 1.41 1.41" />
      <path d="m17.66 17.66 1.41 1.41" />
      <path d="M2 12h2" />
      <path d="M20 12h2" />
      <path d="m6.34 17.66-1.41 1.41" />
      <path d="m19.07 4.93-1.41 1.41" />
    </IconoLucide>
  );
}

/** Mira: Drop Killer (cazar productos en tendencia). */
export function DropKillerIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <circle cx="12" cy="12" r="10" />
      <path d="M22 12h-4" />
      <path d="M6 12H2" />
      <path d="M12 6V2" />
      <path d="M12 22v-4" />
    </IconoLucide>
  );
}

/** Trofeo: Tu Winner (productos ganadores). */
export function TuWinnerIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
      <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
      <path d="M4 22h16" />
      <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
      <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
      <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
    </IconoLucide>
  );
}

/** Marco de escaneo con lupa: Scraping de proveedores. */
export function InstagramIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
      <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
    </IconoLucide>
  );
}

/** La «f» de Facebook. */
export function FacebookIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z" />
    </IconoLucide>
  );
}

/** La nota musical de TikTok. */
export function TikTokIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <path d="M9 12a4 4 0 1 0 4 4V4a5 5 0 0 0 5 5" />
    </IconoLucide>
  );
}

/** El ícono de la red de una captura (Instagram, Facebook o TikTok): cada una lleva el suyo, no el de Instagram para todas. */
export function iconoDeRed(plataforma: string): (props: SVGProps<SVGSVGElement>) => React.JSX.Element {
  return plataforma === "facebook" ? FacebookIcon : plataforma === "tiktok" ? TikTokIcon : InstagramIcon;
}

/** Dos productos frente a frente: Análisis de competencia. */
export function AnalisisCompetenciaIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <rect x="3" y="5" width="7" height="14" rx="1.5" />
      <rect x="14" y="5" width="7" height="14" rx="1.5" />
      <path d="M10 12h4" />
    </Icon>
  );
}

export function ScrapingIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <path d="M3 7V5a2 2 0 0 1 2-2h2" />
      <path d="M17 3h2a2 2 0 0 1 2 2v2" />
      <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
      <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
      <circle cx="12" cy="12" r="3" />
      <path d="m16 16-1.9-1.9" />
    </IconoLucide>
  );
}

/** Lista con marcas: Selección de productos. */
export function SeleccionIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <path d="m3 17 2 2 4-4" />
      <path d="m3 7 2 2 4-4" />
      <path d="M13 6h8" />
      <path d="M13 12h8" />
      <path d="M13 18h8" />
    </IconoLucide>
  );
}

/** Destellos: Creación de ofertas (la oferta se arma con IA). */
export function OfertaIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z" />
      <path d="M20 3v4" />
      <path d="M22 5h-4" />
      <path d="M4 17v2" />
      <path d="M5 18H3" />
    </IconoLucide>
  );
}

/** Claqueta de cine: Generador de videos. */
export function ClaquetaIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <path d="M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3Z" />
      <path d="m6.2 5.3 3.1 3.9" />
      <path d="m12.4 3.4 3.1 4" />
      <path d="M3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
    </IconoLucide>
  );
}

/** Ventana de navegador con su portada: Generador de landings. */
export function LandingIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <rect width="18" height="18" x="3" y="3" rx="2" />
      <path d="M3 9h18" />
      <path d="M7 6h.01" />
      <path d="M10 6h.01" />
      <path d="M7 13h10" />
      <path d="M7 17h6" />
    </IconoLucide>
  );
}

/** Naranja de Dropi: el del favicon de app.dropi.pa (#FF9045, el mismo de su hoja de estilos). */
export const NARANJA_DROPI = "#FF9045";

/** Los rasgos de la mascota de Dropi (cabeza, audífono, antena y flecha) dibujados con un solo color. */
function RasgosDropi({ color }: { color: string }) {
  return (
    <>
      {/* La cabeza. */}
      <path d="M9.6 8.6c1.3-1.2 3.3-1.7 5.3-1.4 3 .5 5 2.8 5 5.7 0 3.3-2.6 5.7-5.8 5.7-2.6 0-4.5-1-5.4-2.7-.8-1.5-.8-3.3-.3-4.8.3-.9.6-1.8 1.2-2.5z" fill={color} />
      {/* El audífono: la diadema y el auricular. */}
      <path d="M5.9 13.2c0-3.6 2.4-6.4 5.8-6.9" fill="none" stroke={color} strokeWidth="1.3" strokeLinecap="round" />
      <rect x="4.4" y="11.6" width="2.9" height="4.4" rx="1.3" fill={color} />
      {/* La antena. */}
      <path d="M7.2 8.4 5.9 6.9" stroke={color} strokeWidth="1.2" strokeLinecap="round" />
      <circle cx="5.5" cy="6.4" r="1" fill={color} />
      {/* La flecha de abajo. */}
      <path d="M14.4 20.2c1.4.2 2.8-.3 3.8-1.3" fill="none" stroke={color} strokeWidth="1.2" strokeLinecap="round" />
      <path d="m17.3 18.3 1.1.5-.2 1.2" fill="none" stroke={color} strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" />
    </>
  );
}

/**
 * El logo de Dropi (su mascota con audífonos dentro de un círculo). Por defecto (el menú) va relleno con el color del texto y lo
 * blanco del logo es transparente (una máscara), así se ve bien en los dos temas y al estar seleccionado. Con `marca` va con los
 * colores de Dropi: círculo naranja (`NARANJA_DROPI`) y la mascota en blanco, igual en los dos temas.
 */
export function DropiIcon({ marca = false, ...props }: SVGProps<SVGSVGElement> & { marca?: boolean }) {
  if (marca)
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true" {...props}>
        <circle cx="12" cy="12" r="11" fill={NARANJA_DROPI} />
        <RasgosDropi color="white" />
        {/* Los ojos, dentro de la cabeza. */}
        <ellipse cx="12.9" cy="12.6" rx="1.05" ry="1.55" fill={NARANJA_DROPI} />
        <ellipse cx="16.7" cy="12.6" rx="1.05" ry="1.55" fill={NARANJA_DROPI} />
      </svg>
    );
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...props}>
      <defs>
        <mask id="icono-dropi-mascara" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
          <rect width="24" height="24" fill="white" />
          <RasgosDropi color="black" />
        </mask>
      </defs>
      <circle cx="12" cy="12" r="11" fill="currentColor" mask="url(#icono-dropi-mascara)" />
      {/* Los ojos, dentro de la cabeza. */}
      <ellipse cx="12.9" cy="12.6" rx="1.05" ry="1.55" fill="currentColor" />
      <ellipse cx="16.7" cy="12.6" rx="1.05" ry="1.55" fill="currentColor" />
    </svg>
  );
}

/** Effi: una «E» en un cuadrado redondeado. Por defecto va con el color del texto (la letra es transparente); con `marca`, con el azul de Effi. */
const LETRA_EFFI = "M8 6.5h8.5v2.6h-5.6v1.7h5v2.5h-5v1.6h5.7v2.6H8V6.5Z";
export function EffiIcon({ marca = false, ...props }: SVGProps<SVGSVGElement> & { marca?: boolean }) {
  if (marca)
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true" {...props}>
        <rect x="1" y="1" width="22" height="22" rx="6" fill="#1b6fd1" />
        <path d={LETRA_EFFI} fill="white" />
      </svg>
    );
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...props}>
      <path fillRule="evenodd" fill="currentColor" d={`M7 1h10a6 6 0 0 1 6 6v10a6 6 0 0 1-6 6H7a6 6 0 0 1-6-6V7a6 6 0 0 1 6-6Z${LETRA_EFFI}`} />
    </svg>
  );
}

/**
 * El logo de Drop (una chispa de cuatro puntas dentro de un cuadrado redondeado). Por defecto (el menú) va relleno con el color del texto y la chispa es
 * transparente (una máscara), así se ve bien en los dos temas y al estar seleccionado. Con `marca` va con sus colores: cuadrado negro y chispa blanca, con un
 * borde fino claro para que se distinga sobre el tema oscuro.
 */
const CHISPA_DROP = "M12 3.6c.7 5.1 3.3 7.7 8.4 8.4-5.1.7-7.7 3.3-8.4 8.4-.7-5.1-3.3-7.7-8.4-8.4 5.1-.7 7.7-3.3 8.4-8.4Z";
export function DropIcon({ marca = false, ...props }: SVGProps<SVGSVGElement> & { marca?: boolean }) {
  if (marca)
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true" {...props}>
        <rect x="1" y="1" width="22" height="22" rx="6" fill="#111111" stroke="#ffffff" strokeOpacity=".35" strokeWidth="1" />
        <path d={CHISPA_DROP} fill="white" />
      </svg>
    );
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...props}>
      <defs>
        <mask id="icono-drop-mascara" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
          <rect width="24" height="24" fill="white" />
          <path d={CHISPA_DROP} fill="black" />
        </mask>
      </defs>
      <rect x="1.5" y="1.5" width="21" height="21" rx="6" fill="currentColor" mask="url(#icono-drop-mascara)" />
    </svg>
  );
}

/**
 * El logo de Dunamixfy (9 nov 2026): la «X» de su marca dentro de un cuadrado redondeado. Por defecto (el menú) va relleno con el color del texto y la X es transparente
 * (una máscara), como Drop. Con `marca` va con sus colores: cuadrado grafito y la X en su degradado azul verdoso.
 */
const X_DUNAMIXFY = "M5.6 6.2h3.9l2.5 3.5 2.5-3.5h3.9l-4.4 5.8 4.4 5.8h-3.9L12 14.3l-2.5 3.5H5.6l4.4-5.8-4.4-5.8Z";
export function DunamixfyIcon({ marca = false, ...props }: SVGProps<SVGSVGElement> & { marca?: boolean }) {
  if (marca)
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true" {...props}>
        <defs>
          <linearGradient id="icono-dunamixfy-degradado" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0" stopColor="#19b4d8" />
            <stop offset="1" stopColor="#0cf5b8" />
          </linearGradient>
        </defs>
        <rect x="1" y="1" width="22" height="22" rx="6" fill="#1f2328" stroke="#ffffff" strokeOpacity=".3" strokeWidth="1" />
        <path d={X_DUNAMIXFY} fill="url(#icono-dunamixfy-degradado)" />
      </svg>
    );
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...props}>
      <defs>
        <mask id="icono-dunamixfy-mascara" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
          <rect width="24" height="24" fill="white" />
          <path d={X_DUNAMIXFY} fill="black" />
        </mask>
      </defs>
      <rect x="1.5" y="1.5" width="21" height="21" rx="6" fill="currentColor" mask="url(#icono-dunamixfy-mascara)" />
    </svg>
  );
}

/**
 * El logo de Droplatam (4 dic 2026): una gota dentro de un círculo. Por defecto (el menú) va relleno con el color del texto y la gota es transparente (una máscara), como
 * Dunamixfy. Con `marca` va con su color: círculo azul y la gota en blanco, igual en los dos temas.
 */
const GOTA_DROPLATAM = "M12 4.6c-.3 0-.6.2-.8.5-1.6 2.3-4.4 5.8-4.4 8.6 0 2.9 2.3 5.3 5.2 5.3s5.2-2.4 5.2-5.3c0-2.8-2.8-6.3-4.4-8.6-.2-.3-.5-.5-.8-.5Z";
export const AZUL_DROPLATAM = "#1d4ed8";
export function DroplatamIcon({ marca = false, ...props }: SVGProps<SVGSVGElement> & { marca?: boolean }) {
  if (marca)
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true" {...props}>
        <circle cx="12" cy="12" r="11" fill={AZUL_DROPLATAM} />
        <path d={GOTA_DROPLATAM} fill="#ffffff" />
      </svg>
    );
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...props}>
      <defs>
        <mask id="icono-droplatam-mascara" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
          <rect width="24" height="24" fill="white" />
          <path d={GOTA_DROPLATAM} fill="black" />
        </mask>
      </defs>
      <circle cx="12" cy="12" r="10.5" fill="currentColor" mask="url(#icono-droplatam-mascara)" />
    </svg>
  );
}

/** Almacén con estantes: Bodegas. */
export function BodegaIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <path d="M22 8.35V20a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8.35A2 2 0 0 1 3.26 6.5l8-3.2a2 2 0 0 1 1.48 0l8 3.2A2 2 0 0 1 22 8.35Z" />
      <path d="M6 18h12" />
      <path d="M6 14h12" />
      <rect width="12" height="12" x="6" y="10" />
    </IconoLucide>
  );
}

/** Pin de mapa: Ubicaciones (bins de una bodega). */
export function CorreoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <rect x="2" y="4" width="20" height="16" rx="2" />
      <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
    </IconoLucide>
  );
}

export function UbicacionIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0" />
      <circle cx="12" cy="10" r="3" />
    </IconoLucide>
  );
}

/** Barras con una línea que sube: Ventas Dropi. */
export function VentasIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <path d="M3 3v16a2 2 0 0 0 2 2h16" />
      <path d="M8 17v-4" />
      <path d="M13 17v-6" />
      <path d="M18 17V8" />
      <path d="m7 9 5-4 4 2 4-3" />
    </IconoLucide>
  );
}

/** Tendencia al alza: Productos y márgenes. */
export function MargenIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <path d="M22 7 13.5 15.5 8.5 10.5 2 17" />
      <path d="M16 7h6v6" />
    </IconoLucide>
  );
}

/** Persona con engranaje: Usuarios y roles. */
export function PuestosIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <rect x="16" y="16" width="6" height="6" rx="1" />
      <rect x="2" y="16" width="6" height="6" rx="1" />
      <rect x="9" y="2" width="6" height="6" rx="1" />
      <path d="M5 16v-3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v3" />
      <path d="M12 12V8" />
    </IconoLucide>
  );
}

/** Un reloj con una línea que sube: Rendimiento del equipo (la jornada de cada persona). */
export function RendimientoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </IconoLucide>
  );
}

export function UsuariosIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <circle cx="18" cy="15" r="3" />
      <circle cx="9" cy="7" r="4" />
      <path d="M10 15H6a4 4 0 0 0-4 4v2" />
      <path d="m21.7 16.4-.9-.3" />
      <path d="m15.2 13.9-.9-.3" />
      <path d="m16.6 18.7.3-.9" />
      <path d="m19.1 12.2.3-.9" />
      <path d="m19.6 18.7-.4-1" />
      <path d="m16.8 12.3-.4-1" />
      <path d="m14.3 16.6 1-.4" />
      <path d="m20.7 13.8 1-.4" />
    </IconoLucide>
  );
}

/** Corazón en un globo de diálogo: Sugerencias de clientes (lo que un dropshipper nos recomienda). */
export function SugerenciaIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <path d="M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z" />
      <path d="M7.5 9.5c0 .687.265 1.383.697 1.844l3.009 3.264a1.14 1.14 0 0 0 .407.314 1 1 0 0 0 .783-.004 1.14 1.14 0 0 0 .398-.31l3.008-3.264A2.77 2.77 0 0 0 16.5 9.5 2.5 2.5 0 0 0 12 8a2.5 2.5 0 0 0-4.5 1.5" />
    </IconoLucide>
  );
}

/**
 * El ícono de cada página del menú, por su ruta. Va aparte de `AREAS` (nav-data) porque el menú viaja del servidor al
 * navegador como datos y un componente no se puede enviar así. Una página nueva del menú suma aquí su ícono.
 */
export const ICONOS_PAGINA: Record<string, (props: SVGProps<SVGSVGElement>) => React.JSX.Element> = {
  "/": HoyIcon,
  "/ventas-dropi": VentasIcon,
  "/drop-killer": DropKillerIcon,
  "/tu-winner": TuWinnerIcon,
  "/scraping-proveedores": ScrapingIcon,
  "/instagram": InstagramIcon,
  "/sugerencias-clientes": SugerenciaIcon,
  "/seleccion-productos": SeleccionIcon,
  "/creacion-ofertas": OfertaIcon,
  "/generador-videos": ClaquetaIcon,
  "/generador-landings": LandingIcon,
  "/publicaciones-dropi": DropiIcon,
  "/publicaciones-drop": DropIcon,
  "/publicaciones-effi": EffiIcon,
  "/publicaciones-dunamixfy": DunamixfyIcon,
  "/publicaciones-droplatam": DroplatamIcon,
  "/prepublicacion": BarcoIcon,
  "/productos-test": TestIcon,
  "/filtro-productos": FiltroIcon,
  "/crm-dropshippers": DropshipperIcon,
  "/crm-dropshippers/bandeja": ChatIcon,
  "/inteligencia-competitiva": InteligenciaIcon,
  "/analisis-competencia": AnalisisCompetenciaIcon,
  "/pedidos-dropi": PedidoIcon,
  "/alertas": AlertaIcon,
  "/inventario": InventarioIcon,
  "/wms-bodegas": BodegaIcon,
  "/wms-ubicaciones": UbicacionIcon,
  "/compras": ComprasIcon,
  "/producto": ProductoIcon,
  "/retiros": ConciliacionIcon,
  "/extractos": ExtractoIcon,
  "/panel-financiero": PanelFinancieroIcon,
  "/presupuesto": PresupuestoIcon,
  "/planificacion": ProyeccionCajaIcon,
  "/rentabilidad": RentabilidadIcon,
  "/cierre-mes": CierreMesIcon,
  "/clientes-marketing": ClientesMarketingIcon,
  "/ventas-tiendas": VentasTiendasIcon,
  "/ventas-tiendas/pipeline": VentasTiendasIcon,
  "/ventas-tiendas/ordenes": VentasTiendasIcon,
  "/deliverys": DeliverysIcon,
  "/conciliacion-bancaria": ConciliacionBancariaIcon,
  "/estado-resultados": ResultadosIcon,
  "/libro-movimientos": ExtractoIcon,
  "/costos-mercancia": MargenIcon,
  "/bienes-de-uso": BienesUsoIcon,
  "/facturas-equipo": FacturasEquipoIcon,
  "/balance-general": BalanceIcon,
  "/flujo-caja": FlujoCajaIcon,
  "/utilidades": UtilidadesIcon,
  "/proyeccion-caja": ProyeccionCajaIcon,
  "/tesoreria": TesoreriaIcon,
  "/capital-riesgo": CapitalRiesgoIcon,
  "/cuentas-por-cobrar": WalletIcon,
  "/cuentas-por-pagar": GastoIcon,
  "/nomina": NominaIcon,
  "/productos": MargenIcon,
  "/usuarios": UsuariosIcon,
  "/puestos": PuestosIcon,
  "/tareas": TareasIcon,
  "/rendimiento": RendimientoIcon,
  "/wms-productos": TiendaIcon,
  "/wms-productos-dropi": CatalogoIcon,
  "/notificaciones": NotificacionesIcon,
  "/tienda-dashboard": GestionTiendasIcon,
  "/tienda-tablero": GestionTiendasIcon,
  "/tienda-pedidos": PedidoIcon,
  "/tienda-reporteria": ListaIcon,
  "/anuncios-meta": AnunciosIcon,
  "/despacho-ciudad": EnvioIcon,
  "/despacho": PistolaIcon,
  "/inventario-despacho": InventarioIcon,
  "/inventario-pedidos-despacho": EnvioIcon,
  "/llegadas": BarcoIcon,
  "/clientes-fulfillment": TiendaIcon,
  "/tienda-tiendas": TiendaIcon,
};

export function OjoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
    </Icon>
  );
}

export function OjoTachadoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M3 3l18 18" />
      <path d="M10.6 6.1A10 10 0 0 1 12 6c6.5 0 10 6 10 6a17 17 0 0 1-3.2 3.8M6.6 6.7C3.8 8.4 2 12 2 12s3.5 6 10 6c1.6 0 3-.4 4.3-1M9.9 9.9a3 3 0 0 0 4.2 4.2" />
    </Icon>
  );
}

export function CandadoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </Icon>
  );
}

/** El candado abierto: un ID público, que se puede privatizar (el cerrado es un privado, que se le quita la privatización). */
export function CandadoAbiertoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 7.75-1.4" />
    </Icon>
  );
}

/** Los controles deslizantes: «Afinar» lo que ve un rol o una persona dentro de un módulo. */
export function AfinarIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="8" cy="17" r="2" />
    </Icon>
  );
}

export function EscudoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />
    </Icon>
  );
}

export function ReiniciarIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M4 12a8 8 0 1 0 8-8" />
      <path d="M4 4v5h5" />
    </Icon>
  );
}

export function PestanasIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3 10h18M9 5v5" />
    </Icon>
  );
}

export function RayoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M13 3L5 14h6l-1 7 8-11h-6z" />
    </Icon>
  );
}

export function ListaIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M4 6h16M4 12h16M4 18h10" />
    </Icon>
  );
}

/** Un megáfono: los anuncios de Meta. */
export function AnunciosIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M3 10v4a1 1 0 0 0 1 1h3l9 5V4L7 9H4a1 1 0 0 0-1 1z" />
      <path d="M19 9a4 4 0 0 1 0 6" />
    </Icon>
  );
}

export function EmbudoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M3 5h18l-7 8v6l-4 2v-8z" />
    </Icon>
  );
}

export function MundoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" />
    </Icon>
  );
}

/** Dos enchufes unidos por un cable: la publicación está conectada con su producto en Dropi. */
export function ConectadoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <path d="M17 21v-2a1 1 0 0 1-1-1v-1a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1a1 1 0 0 1-1 1" />
      <path d="M19 15V6.5a1 1 0 0 0-7 0v11a1 1 0 0 1-7 0V9" />
      <path d="M21 21v-2h-4" />
      <path d="M3 5h4V3" />
      <path d="M7 5a1 1 0 0 1 1 1v1a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a1 1 0 0 1 1-1V3" />
    </IconoLucide>
  );
}

/** Imagen tachada: un producto sin foto (tablero de Producto). */
/** Una foto (lucide «image»): la galería de fotos de una publicación. */
export function FotosIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <rect width="18" height="18" x="3" y="3" rx="2" ry="2" />
      <circle cx="9" cy="9" r="2" />
      <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
    </IconoLucide>
  );
}

export function SinFotoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <path d="m2 2 20 20" />
      <path d="M10.41 10.41a2 2 0 1 1-2.83-2.83" />
      <path d="M13.5 13.5 6 21" />
      <path d="M18 12l3 3" />
      <path d="M3.59 3.59A1.99 1.99 0 0 0 3 5v14a2 2 0 0 0 2 2h14c.55 0 1.052-.22 1.41-.59" />
      <path d="M21 15V5a2 2 0 0 0-2-2H9" />
    </IconoLucide>
  );
}

/** El enchufe desconectado, con el cable cortado: el ID de la publicación no aparece en Dropi. */
export function DesconectadoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <path d="m19 5 3-3" />
      <path d="m2 22 3-3" />
      <path d="M6.3 20.3a2.4 2.4 0 0 0 3.4 0L12 18l-6-6-2.3 2.3a2.4 2.4 0 0 0 0 3.4Z" />
      <path d="M7.5 13.5 10 11" />
      <path d="M10.5 16.5 13 14" />
      <path d="m12 6 6 6 2.3-2.3a2.4 2.4 0 0 0 0-3.4l-2.6-2.6a2.4 2.4 0 0 0-3.4 0Z" />
    </IconoLucide>
  );
}

/** La cámara: «Buscar por imagen» en el buscador de cada lista. */
export function CamaraIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconoLucide {...props}>
      <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z" />
      <circle cx="12" cy="13" r="3" />
    </IconoLucide>
  );
}

/** El logo de Shopify (la bolsa verde), para «entró por Shopify» en Pedidos de tienda. Lleva sus colores de marca. */
export function ShopifyLogo(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 256 292" aria-hidden="true" focusable="false" {...props}>
      <path
        fill="#95BF46"
        d="M223.774 57.34c-.201-1.46-1.48-2.268-2.537-2.357-1.055-.088-23.383-1.743-23.383-1.743s-15.507-15.395-17.209-17.099c-1.703-1.703-5.029-1.185-6.32-.805-.19.056-3.388 1.043-8.678 2.68-5.18-14.906-14.322-28.604-30.405-28.604-.444 0-.901.018-1.358.044C129.31 3.407 123.644.779 118.75.779c-37.465 0-55.364 46.835-60.976 70.635-14.558 4.511-24.9 7.718-26.221 8.133-8.126 2.549-8.383 2.805-9.45 10.462C21.3 95.806.038 260.235.038 260.235l165.678 31.042 89.77-19.42S223.973 58.8 223.775 57.34zM156.49 40.848l-14.019 4.339c.005-.988.01-1.96.01-3.023 0-9.264-1.286-16.723-3.349-22.636 8.287 1.04 13.806 10.469 17.358 21.32zm-27.638-19.483c2.304 5.773 3.802 14.058 3.802 25.238 0 .572-.005 1.095-.01 1.624-9.117 2.824-19.024 5.89-28.953 8.966 5.575-21.516 16.025-31.908 25.161-35.828zm-11.131-10.537c1.617 0 3.246.549 4.805 1.622-12.007 5.65-24.877 19.88-30.312 48.297l-22.886 7.088C75.694 46.16 90.81 10.828 117.72 10.828z"
      />
      <path fill="#5E8E3E" d="M221.237 54.983c-1.055-.088-23.383-1.743-23.383-1.743s-15.507-15.395-17.209-17.099c-.637-.634-1.496-.959-2.394-1.099l-12.527 256.233 89.762-19.418S223.972 58.8 223.774 57.34c-.201-1.46-1.48-2.268-2.537-2.357" />
      <path
        fill="#FFF"
        d="M135.242 104.585l-11.069 32.926s-9.698-5.176-21.586-5.176c-17.428 0-18.305 10.937-18.305 13.693 0 15.038 39.2 20.8 39.2 56.024 0 27.713-17.577 45.558-41.277 45.558-28.44 0-42.984-17.7-42.984-17.7l7.615-25.16s14.95 12.835 27.565 12.835c8.243 0 11.596-6.49 11.596-11.232 0-19.616-32.16-20.491-32.16-52.724 0-27.129 19.472-53.382 58.778-53.382 15.145 0 22.627 4.338 22.627 4.338"
      />
    </svg>
  );
}

/** El logo de WhatsApp (verde), para «lo tomó el bot por WhatsApp» en Pedidos de tienda. Lleva sus colores de marca. */
export function WhatsAppLogo(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" {...props}>
      <path
        fill="#25D366"
        d="M.057 24l1.687-6.163a11.867 11.867 0 0 1-1.587-5.946C.16 5.335 5.495 0 12.05 0a11.817 11.817 0 0 1 8.413 3.488 11.824 11.824 0 0 1 3.48 8.414c-.003 6.557-5.338 11.892-11.893 11.892a11.9 11.9 0 0 1-5.688-1.448L.057 24z"
      />
      <path
        fill="#FFF"
        d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51a12.8 12.8 0 0 0-.57-.01c-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347"
      />
    </svg>
  );
}

/** Un robot: la IA que responde sola (el control del bot en el chat de WhatsApp de tienda). */
export function RobotIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <rect x="4" y="8" width="16" height="11" rx="3" />
      <path d="M12 8V5M10 4h4" />
      <path d="M9 13v1M15 13v1" />
      <path d="M2 13v2M22 13v2" />
    </Icon>
  );
}

/** Una corneta con ondas de sonido (el aviso suena). */
export function SonidoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M11 5L6 9H3v6h3l5 4z" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
    </Icon>
  );
}

/** Una corneta tachada (el aviso está silenciado). */
export function SilencioIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="M11 5L6 9H3v6h3l5 4z" />
      <path d="M16 9.5l5 5M21 9.5l-5 5" />
    </Icon>
  );
}
