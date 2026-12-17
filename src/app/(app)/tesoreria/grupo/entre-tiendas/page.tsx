import { limitadoATiendas, SoloTodaLaEmpresa } from "@/components/finanzas/solo-toda-la-empresa";
import { EncabezadoAF4 } from "@/components/af4/encabezado-af4";
import { FilaKpiAF4, KpiAF4 } from "@/components/af4/kpi-af4";
import { Pagina } from "@/components/ui/pagina";
import { hoyPanama } from "@/lib/af4/fecha";
import { dineroKpi } from "@/lib/af4/formato";
import { requireModulo } from "@/lib/auth";
import { saldosEntreTiendas } from "@/lib/finanzas/cuentas-tiendas";
import { createServiceClient } from "@/lib/supabase/server";
import { AvisoTesoreria } from "../../aviso";
import { cargarEntreTiendas } from "./datos";
import { VistaEntreTiendas } from "./vista-tiendas";

export const metadata = { title: "Entre tiendas" };

export const dynamic = "force-dynamic";

/**
 * Cuentas entre tiendas de una misma empresa (16 dic 2026, pedido de María José; migración 1036): el saldo de cada par, la
 * compensación cuando se deben las dos y la transferencia que salda lo que queda, que se concilia con el banco.
 */
export default async function EntreTiendasPage() {
  const usuario = await requireModulo("tesoreria");
  if (await limitadoATiendas()) return <SoloTodaLaEmpresa titulo="Tesorería" />;
  const datos = await cargarEntreTiendas(createServiceClient());
  if ("error" in datos) {
    return (
      <Pagina ancho="ancha" className="flex flex-col gap-6">
        <EncabezadoAF4 titulo="Entre tiendas" imprimir={false} />
        <AvisoTesoreria>{datos.error}</AvisoTesoreria>
      </Pagina>
    );
  }
  const saldos = saldosEntreTiendas(datos.movs);
  const total = saldos.reduce((a, s) => a + s.neto, 0);
  const compensable = saldos.reduce((a, s) => a + s.compensable, 0);
  const pares = saldos.filter((s) => s.neto > 0.004).length;
  const transferido = datos.movs.filter((m) => m.tipo === "transferencia").reduce((a, m) => a + m.monto, 0);
  const puedeEscribir = !usuario.modulosSoloLectura.includes("tesoreria");
  return (
    <Pagina ancho="ancha" className="flex flex-col gap-6">
      <EncabezadoAF4 titulo="Entre tiendas" />
      <FilaKpiAF4>
        <KpiAF4 titulo="Saldo entre tiendas" destacado valor={dineroKpi(total)} subtexto="Neto de cada par · sin interés" />
        <KpiAF4 titulo="Pares con saldo" valor={String(pares)} subtexto="Tiendas que se deben algo" />
        <KpiAF4 titulo="Se puede compensar" valor={dineroKpi(compensable)} subtexto="Se deben en los dos sentidos" />
        <KpiAF4 titulo="Saldado con transferencias" valor={dineroKpi(transferido)} subtexto="Movimientos en el libro para conciliar" />
      </FilaKpiAF4>
      <VistaEntreTiendas datos={datos} hoy={hoyPanama()} puedeEscribir={puedeEscribir} />
    </Pagina>
  );
}
