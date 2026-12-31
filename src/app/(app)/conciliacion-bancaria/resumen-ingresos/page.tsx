import { after } from "next/server";
import { anotarEntradaBancos } from "@/lib/conciliacion/registro-bancos";
import { EstadoVacio } from "@/components/ui/estado-vacio";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import { COBROS_DESDE, plata } from "@/lib/conciliacion/cobros-tiendas";
import { MODULO_COBROS, tiendasYCuentas } from "@/lib/conciliacion/cobros-tiendas-contexto";
import { cargarResumenIngresos, SIN_MIGRACION_COBROS } from "@/lib/conciliacion/cobros-tiendas-datos";
import type { ResumenIngresos, TiendaResumen } from "@/lib/conciliacion/resumen-ingresos";
import { diaEnPanama } from "@/lib/dia-panama";
import { cargarTiendasPermitidas } from "@/lib/finanzas/cargar-tiendas-permitidas";
import { filtrarUnidades } from "@/lib/finanzas/tiendas-permitidas";
import { puedeVerPais } from "@/lib/paises-permitidos";
import { mesElegido, mesesDeReporteria, nombreMes } from "@/lib/reporteria/periodo";
import { createServiceClient } from "@/lib/supabase/server";
import { ElegirMesResumen } from "./elegir-mes";

export const metadata = { title: "Resumen de ingresos" };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Conciliación bancaria › Resumen de ingresos: lo que el banco respaldó de cada tienda en el mes, contra la Reportería. No va al libro.
export default async function ResumenIngresosPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const usuario = await requireModulo(MODULO_COBROS);
  after(() => anotarEntradaBancos(usuario, "Resumen de ingresos"));
  const sp = await searchParams;
  const supabase = createServiceClient();
  const [{ tiendas, cuentas }, permitidas] = await Promise.all([tiendasYCuentas(supabase), cargarTiendasPermitidas()]);
  const ve = puedeVerPais(usuario.paisesPermitidos, "PA") && tiendas.length > 0 && filtrarUnidades(permitidas, tiendas).length === tiendas.length;
  const hoy = diaEnPanama();
  const meses = mesesDeReporteria(hoy).filter((m) => m >= COBROS_DESDE.slice(0, 7));
  const pedido = mesElegido(sp.mes, hoy);
  const mes = meses.includes(pedido) ? pedido : meses[0];
  const r = ve ? await cargarResumenIngresos(supabase, tiendas, cuentas, mes) : null;
  return (
    <Pagina ancho="ancha" className="flex flex-col gap-4">
      <EncabezadoPagina titulo="Resumen de ingresos" oculto />
      {!r ? (
        <EstadoVacio mensaje="Esta pantalla es para quien ve todas las tiendas que se concilian." />
      ) : "faltaMigracion" in r ? (
        <EstadoVacio mensaje={SIN_MIGRACION_COBROS} />
      ) : (
        <>
          <ElegirMesResumen mes={mes} meses={meses.map((m) => ({ mes: m, nombre: nombreMes(m) }))} />
          <TablaResumen r={r} mes={nombreMes(mes)} />
        </>
      )}
    </Pagina>
  );
}

const con = (n: number) => (n ? `${n < 0 ? "−" : ""}${plata(Math.abs(n))}` : "—");

function TablaResumen({ r, mes }: { r: ResumenIngresos; mes: string }) {
  const total = (f: (t: TiendaResumen) => number) => r.tiendas.reduce((s, t) => s + f(t), 0);
  const fila = (nombre: string, f: (t: TiendaResumen) => number, clase = "", nota?: (t: TiendaResumen) => string | null) => (
    <tr key={nombre} className={`border-t border-border/60 ${clase}`}>
      <th scope="row" className={`px-4 py-2 text-left ${clase ? "" : "font-normal"}`}>
        {nombre}
      </th>
      {r.tiendas.map((t) => (
        <td key={t.tienda} className="px-4 py-2 text-right tabular-nums">
          {con(f(t))}
          {nota?.(t) && <span className="block text-xs font-normal text-muted-foreground">{nota(t)}</span>}
        </td>
      ))}
      <td className="px-4 py-2 text-right font-medium tabular-nums">{con(total(f))}</td>
    </tr>
  );
  const franja = (texto: string) => (
    <tr className="border-t border-border bg-muted">
      <th scope="colgroup" colSpan={r.tiendas.length + 2} className="px-4 py-2 text-left text-xs font-medium text-muted-foreground">
        {texto}
      </th>
    </tr>
  );
  const fuerte = "font-semibold";
  return (
    <div className="flex flex-col gap-4">
      <div className="overflow-x-auto rounded-xl border border-border bg-card" tabIndex={0} role="region" aria-label={`Ingresos de ${mes} por tienda`}>
        <table className="w-full min-w-[40rem] text-sm">
          <thead>
            <tr>
              <th scope="col" className="px-4 py-2 text-left font-medium">
                {mes}
              </th>
              {r.tiendas.map((t) => (
                <th key={t.tienda} scope="col" className="px-4 py-2 text-right font-semibold">
                  {t.tienda}
                </th>
              ))}
              <th scope="col" className="px-4 py-2 text-right font-semibold">
                Total
              </th>
            </tr>
          </thead>
          <tbody>
            {franja("Conciliado con el banco")}
            {r.tiendas[0]?.metodos.map((m, i) => fila(m.nombre, (t) => t.metodos[i].monto, "", (t) => (t.metodos[i].pedidos ? `${t.metodos[i].pedidos} ${t.metodos[i].pedidos === 1 ? "pedido" : "pedidos"}` : null)))}
            {fila("Ventas externas", (t) => t.externas)}
            {fila("Otros ingresos", (t) => t.otros)}
            {fila("Total del banco", (t) => t.banco, fuerte)}
            {franja("Reportería")}
            {fila("Entregado y acreditado", (t) => t.entregado)}
            {fila("Ventas externas y otros ingresos", (t) => t.externas + t.otros)}
            {fila("Total de la Reportería", (t) => t.reporteria, fuerte)}
            {fila("Diferencia", (t) => t.diferencia, fuerte)}
            {fila("Acreditado y todavía sin entregar", (t) => t.sinEntregar)}
          </tbody>
        </table>
      </div>
      {r.propinas > 0 && (
        <p className="m-0 text-sm">
          Aparte, <b className="font-semibold tabular-nums">{plata(r.propinas)}</b> de lo que entró son propinas de los repartidores: no son venta de ninguna tienda y se les pagan en su semana.
        </p>
      )}
      {r.sinRepartir !== 0 && (
        <p className="m-0 text-sm">
          Entraron {plata(r.conciliado)} ya conciliados y {plata(r.repartido)} tienen su tienda: quedan <b className="font-semibold tabular-nums">{con(r.sinRepartir)}</b> de cobros de Yappy y MiPOS sin pedido, comisiones y ajustes.
        </p>
      )}
    </div>
  );
}
