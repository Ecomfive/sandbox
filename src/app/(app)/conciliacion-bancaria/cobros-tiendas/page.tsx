import { after } from "next/server";
import { anotarEntradaBancos } from "@/lib/conciliacion/registro-bancos";
import { EstadoVacio } from "@/components/ui/estado-vacio";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import { acreditadosAMano, cargarAdelantados } from "@/lib/conciliacion/adelantados";
import { COBROS_DESDE } from "@/lib/conciliacion/cobros-tiendas";
import { MODULO_COBROS, tiendasYCuentas } from "@/lib/conciliacion/cobros-tiendas-contexto";
import { cargarCobros, SIN_MIGRACION_COBROS } from "@/lib/conciliacion/cobros-tiendas-datos";
import { pendientesDeCobro } from "@/lib/conciliacion/cobros-tiendas-servidor";
import { diaEnPanama } from "@/lib/dia-panama";
import { cargarTiendasPermitidas } from "@/lib/finanzas/cargar-tiendas-permitidas";
import { filtrarUnidades } from "@/lib/finanzas/tiendas-permitidas";
import { puedeVerPais } from "@/lib/paises-permitidos";
import { mesElegido, mesesDeReporteria, nombreMes } from "@/lib/reporteria/periodo";
import { createServiceClient } from "@/lib/supabase/server";
import { cargarPagosDeliverys } from "@/lib/despacho/adelanto-delivery-datos";
import { MODULO_RESPALDO_ADELANTO } from "@/lib/despacho/pago-adelanto";
import { esAdministrador } from "@/lib/permisos/acceso";
import { CobrosTiendas } from "./cobros-tiendas";
import { PagosDeliverys } from "./pagos-deliverys";

export const metadata = { title: "Cobros de tiendas" };
export const dynamic = "force-dynamic";
// Cada paso del cruce (leer comprobantes, acreditar) es una acción de esta página.
export const maxDuration = 300;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function CobrosTiendasPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const usuario = await requireModulo(MODULO_COBROS);
  after(() => anotarEntradaBancos(usuario, "Cobros de tiendas"));
  const sp = await searchParams;
  const supabase = createServiceClient();
  const [{ tiendas, cuentas }, permitidas] = await Promise.all([tiendasYCuentas(supabase), cargarTiendasPermitidas()]);
  const aviso = (mensaje: string) => (
    <Pagina ancho="ancha">
      <EncabezadoPagina titulo="Cobros de tiendas" oculto />
      <EstadoVacio mensaje={mensaje} />
    </Pagina>
  );
  // El banco es de las tres tiendas: con una sola a la vista no se puede conciliar.
  if (!puedeVerPais(usuario.paisesPermitidos, "PA") || !tiendas.length || filtrarUnidades(permitidas, tiendas).length < tiendas.length) return aviso("Esta pantalla es para quien ve todas las tiendas que se concilian.");
  if (!cuentas.length) return aviso("En Finanzas no existe ninguna de las cuentas de las tiendas (Banco General y BAC).");

  const hoy = diaEnPanama();
  const linea = typeof sp.linea === "string" && UUID.test(sp.linea) ? sp.linea : null;
  const cobro = !linea && typeof sp.cobro === "string" && UUID.test(sp.cobro) ? sp.cobro : null;
  // Un enlace a una línea o a una transacción abre su mes.
  const { data: suya } = linea || cobro ? await supabase.from(linea ? "conc_lineas" : "conc_fuentes_cobro").select("fecha").eq("id", (linea ?? cobro)!).maybeSingle() : { data: null };
  const meses = mesesDeReporteria(hoy).filter((m) => m >= COBROS_DESDE.slice(0, 7));
  const pedido = suya ? String(suya.fecha).slice(0, 7) : mesElegido(sp.mes, hoy);
  const mes = meses.includes(pedido) ? pedido : meses[0];
  const datos = await cargarCobros(supabase, tiendas, cuentas, mes);
  if ("faltaMigracion" in datos) return aviso(SIN_MIGRACION_COBROS);
  const admin = esAdministrador(usuario);
  const edita = (m: string) => usuario.modulos.includes(m) && !usuario.modulosSoloLectura.includes(m);
  // Los pagos por adelantado de los deliverys (31 dic 2026): arriba, porque el delivery espera en la puerta. Los del usuario de prueba, solo a administradores.
  const [pendientes, adelantados, aMano, pagosDeliverys] = await Promise.all([
    pendientesDeCobro(supabase, tiendas),
    cargarAdelantados(supabase, tiendas),
    acreditadosAMano(supabase, tiendas),
    cargarPagosDeliverys(supabase, admin).catch(() => null),
  ]);
  // El aviso de la campana abre los pagos por adelantado, con su pedido de primero.
  const verAdelantados = sp.ver === "adelantados";
  const primero = verAdelantados && typeof sp.pedido === "string" ? sp.pedido : null;

  return (
    <Pagina ancho="ancha" className="flex flex-col gap-4">
      <EncabezadoPagina titulo="Cobros de tiendas" oculto />
      {pagosDeliverys && <PagosDeliverys pagos={pagosDeliverys} puedeResponder={!usuario.vistaPrevia && (admin || edita(MODULO_COBROS) || edita(MODULO_RESPALDO_ADELANTO))} />}
      <CobrosTiendas
        key={`${mes}|${verAdelantados}|${primero ?? ""}|${linea ?? cobro ?? ""}`}
        datos={datos}
        pendientes={pendientes}
        adelantados={[...adelantados].sort((a, b) => Number(b.ordenId === primero) - Number(a.ordenId === primero))}
        aMano={aMano}
        abrirAdelantados={verAdelantados}
        cuentas={cuentas}
        tiendas={tiendas}
        mes={mes}
        meses={meses.map((m) => ({ mes: m, nombre: nombreMes(m) }))}
        puedeEscribir={!usuario.modulosSoloLectura.includes(MODULO_COBROS)}
        filaInicial={linea ?? cobro}
      />
    </Pagina>
  );
}
