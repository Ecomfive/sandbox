import { diaConNombre, diaCorto, finSemanaPago, sinTiendaDe, textoLinea, type ResumenDelivery } from "@/lib/despacho/control-envios";
import { plata } from "@/lib/despacho/panel-repartidor";
import { NavRepartidor } from "./piezas";
import { VinculoPagos } from "./vinculo-pagos";

/**
 * Mis pagos › Detalle día por día (25 nov 2026, pantalla 6 del prototipo aprobado): cada día con asignados, entregados, cambios y complementos,
 * fallidos, retiros y lo que suma, y cómo se calcula. Lo usan el panel y la vista de demostración (4 dic 2026).
 */
export function DetalleSemana({ jueves, resumen, principal }: { jueves: string; resumen: ResumenDelivery; principal: boolean }) {
  const fin = finSemanaPago(jueves);
  // Todas las propinas y ajustes: los de cada tienda (ClickSi incluida) y los que no la dicen.
  const deMas = Object.values(resumen.extras ?? {}).reduce((s, x) => s + x.propinas + x.ajustes, sinTiendaDe(resumen));
  return (
    <>
      <header className="flex items-center gap-2.5 bg-primario px-[18px] py-3.5 text-white">
        <VinculoPagos ruta="/pagos" aria="Volver a Mis pagos" className="flex size-10 items-center justify-center text-white">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </VinculoPagos>
        <span className="flex flex-col gap-0.5">
          <b className="text-lg">Detalle día por día</b>
          <span className="text-xs opacity-90">
            Jue {diaCorto(jueves)} al mié {diaCorto(fin)}/{fin.slice(0, 4)}
          </span>
        </span>
      </header>
      <div className="flex flex-1 flex-col gap-2.5 p-3.5">
        {resumen.dias.length === 0 && <p className="m-0 rounded-[14px] bg-white p-3 text-sm text-[#636363]">Todavía no hay pedidos en esta semana.</p>}
        {resumen.dias.map((d) => (
          <section key={d.dia} className="flex flex-col gap-1.5 rounded-[14px] border border-[#e3e3e3] bg-white px-3 py-2.5">
            <div className="flex items-center justify-between">
              <b className="text-sm">{diaConNombre(d.dia)}</b>
              <b className="text-[15px] text-[#5b2386]">{plata(d.pago)}</b>
            </div>
            <div className="grid grid-cols-5 gap-1 text-center">
              {(
                [
                  [d.asignados, "Asignados"],
                  [d.entregados, "Entregados"],
                  [d.cambios, "Cambios y compl."],
                  [d.fallidos, "Fallidos"],
                  [d.retiros, "Retiros"],
                ] as const
              ).map(([n, t]) => (
                <span key={t} className="flex flex-col">
                  <b className="text-sm">{n}</b>
                  <span className="text-[9px] text-[#636363]">{t}</span>
                </span>
              ))}
            </div>
            {(resumen.fichas ?? []).map((f) => {
              const suyo = f.dias.find((x) => x.dia === d.dia);
              return suyo ? (
                <span key={f.courier} className="flex justify-between border-t border-[#f0f0f0] pt-1.5 text-xs text-[#636363]">
                  <span>
                    <b className="text-[#3f3f46]">{f.titulo}</b> · {suyo.asignados} asignados, {suyo.entregados + (suyo.compartidas ?? 0) + (suyo.fueraRuta ?? 0)} entregados
                  </span>
                  <b>{plata(suyo.pago)}</b>
                </span>
              ) : null;
            })}
          </section>
        ))}
        <section className="flex flex-col gap-1 rounded-[14px] bg-primario-suave px-3 py-2.5 text-[13px] text-[#3f3f46]">
          <b className="text-[13px] text-[#5b2386]">Cómo se calcula</b>
          {resumen.lineas
            .filter((l) => l.cantidad > 0)
            .map((l) => (
              <span key={l.concepto} className="flex justify-between">
                <span>{textoLinea(l)}</span>
                <b>{plata(l.total)}</b>
              </span>
            ))}
          {deMas !== 0 && (
            <span className="flex justify-between">
              <span>Propinas y ajustes</span>
              <b>{plata(deMas)}</b>
            </span>
          )}
          <span>
            Entrega y fallido con evidencia: {plata(resumen.tarifas.entrega)} · cambio, complemento y retiro: {plata(resumen.tarifas.cambio)} · fuera de ruta:{" "}
            {plata(resumen.tarifas.fueraRuta ?? 4)}. Una entrega compartida reparte la de entrega entre sus pedidos. Los pospuestos y los fallidos sin foto no se pagan.
          </span>
          <span>
            {principal ? `De eso, te paga Oceans ${plata(resumen.totalOceans)} y ClickSi ${plata(resumen.clicksi)} aparte.` : `Total a pagarte: ${plata(resumen.totalOceans)}.`}
          </span>
        </section>
      </div>
      <NavRepartidor activa="pagos" />
    </>
  );
}
