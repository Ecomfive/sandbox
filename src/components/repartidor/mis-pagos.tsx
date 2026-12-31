import type { ReactNode } from "react";
import { diaCorto, finSemanaPago, nombreTienda, sinTiendaDe, textoExtras, TIENDAS_OCEANS, type ResumenDelivery } from "@/lib/despacho/control-envios";
import type { SemanaGuardada } from "@/lib/despacho/datos-control";
import type { ComprobantePago } from "@/lib/despacho/comprobantes-pago";
import { plata } from "@/lib/despacho/panel-repartidor";
import type { SemanaEnVivo } from "@/app/repartidor/pagos/datos";
import { NavRepartidor, PastillaTienda } from "./piezas";
import { VinculoPagos } from "./vinculo-pagos";

// App del delivery › Mis pagos (25 nov 2026, pantalla 3 del prototipo aprobado https://claude.ai/artifact/8mbjcbJGELtkGhvmpSdKhX): el cierre de la
// semana (por tienda, propinas y ajustes, lo que paga Oceans y lo que paga ClickSi aparte, los conteos y la nota de Despacho), «Firmar recibo de
// Oceans», «Ver el detalle día por día» y las semanas anteriores con «Ver mi recibo».

const rango = (jueves: string) => `Jue ${diaCorto(jueves)} al mié ${diaCorto(finSemanaPago(jueves))}/${finSemanaPago(jueves).slice(0, 4)}`;

function Tiendas({ r, principal }: { r: ResumenDelivery; principal: boolean }) {
  const orden = (t: string) => {
    const i = (TIENDAS_OCEANS as readonly string[]).indexOf(t);
    return i < 0 ? 99 : i;
  };
  const tiendas = Object.entries(r.porTienda).sort(([a], [b]) => orden(a) - orden(b));
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      {tiendas.map(([t, m]) => (
        <span key={t} className="flex justify-between">
          <span>
            <PastillaTienda tienda={nombreTienda(t)} />
            <DeMas texto={textoExtras(r.extras?.[t])} />
          </span>
          <b>{plata(m)}</b>
        </span>
      ))}
      {sinTiendaDe(r) !== 0 && (
        <span className="flex justify-between text-[#636363]">
          <span>Propinas y ajustes</span>
          <b>{plata(sinTiendaDe(r))}</b>
        </span>
      )}
      <span className="flex justify-between rounded-[10px] bg-primario-suave px-2.5 py-2 text-[#5b2386]">
        <span className="font-semibold">{principal ? "Te paga Oceans" : "Total a pagarte"}</span>
        <b className="text-[17px]">{plata(r.totalOceans)}</b>
      </span>
      {principal && (
        <span className="flex justify-between px-2.5">
          <span>
            Te paga <PastillaTienda tienda="CLICKSI" />
            <DeMas texto={textoExtras(r.extras?.CLICKSI)} />
          </span>
          <b>{plata(r.clicksi)}</b>
        </span>
      )}
    </div>
  );
}

/** «incluye $2.00 de propinas», debajo de la tienda. */
const DeMas = ({ texto }: { texto: string }) => (texto ? <span className="block text-[11px] text-[#636363]">{texto}</span> : null);

/** Con varias fichas (Deimibel), lo de cada una: el pago sigue siendo uno solo. */
function Fichas({ r }: { r: ResumenDelivery }) {
  if ((r.fichas?.length ?? 0) < 2) return null;
  return (
    <div className="flex flex-col gap-1.5 rounded-[10px] bg-[#fafafa] px-2.5 py-2 text-[13px]">
      <b className="text-[11px] tracking-wide text-[#636363]">POR FICHA</b>
      {r.fichas!.map((f) => (
        <span key={f.courier} className="flex justify-between gap-2">
          <span>
            <b>{f.titulo}</b> · {f.asignados} pedido{f.asignados === 1 ? "" : "s"}
            <span className="block text-[11px] text-[#636363]">
              {[...Object.entries(f.porTienda), ...(f.clicksi ? [["CLICKSI", f.clicksi] as const] : [])].map(([t, m]) => (
                <span key={t} className="mt-0.5 mr-2 inline-flex items-center gap-1">
                  <PastillaTienda tienda={nombreTienda(t)} /> {plata(m)}
                </span>
              ))}
              {!Object.keys(f.porTienda).length && !f.clicksi && "Todavía sin pedidos cerrados"}
            </span>
          </span>
          <b>{plata(f.total)}</b>
        </span>
      ))}
    </div>
  );
}

/** La nota de Despacho y los comprobantes de pago de una semana (31 dic 2026, pedido de María José): en cualquier semana, no solo en la que se firma. */
function NotaYPago({ id, nota, comprobantes }: { id: string | null; nota: string | null; comprobantes: ComprobantePago[] }) {
  return (
    <>
      {nota && (
        <div className="rounded-[10px] bg-[#fafafa] px-2.5 py-2 text-[13px] whitespace-pre-line text-[#3f3f46]">
          <b className="block text-[11px] tracking-wide text-[#636363]">NOTA DE DESPACHO</b>
          {nota}
        </div>
      )}
      {id &&
        comprobantes.map((c, i) => (
          <VinculoPagos key={c.ruta} ruta={`/pagos/comprobante/${id}?n=${i}`} firma nueva className="text-left text-[13px] font-semibold text-primario">
            Ver comprobante de pago{comprobantes.length > 1 ? ` ${i + 1}` : ""}
          </VinculoPagos>
        ))}
    </>
  );
}

function Conteos({ r }: { r: ResumenDelivery }) {
  const cajas: [number, string][] = [
    [r.entregados, "Entregados"],
    [r.cambios, "Cambios y compl."],
    [r.retiros, "Retiros"],
    [r.fallidos, "Fallidos"],
  ];
  return (
    <div className="grid grid-cols-4 gap-1.5 text-center">
      {cajas.map(([n, t]) => (
        <div key={t} className="flex flex-col rounded-[10px] bg-[#fafafa] px-0.5 py-1.5">
          <b className="text-base">{n}</b>
          <span className="text-[10px] text-[#636363]">{t}</span>
        </div>
      ))}
    </div>
  );
}

function Tarjeta({ titulo, sub, chip, children }: { titulo: string; sub: string; chip: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5 rounded-2xl border border-[#dcc6f3] bg-white px-4 py-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <b className="text-base">{titulo}</b>
          <span className="text-xs text-[#636363]">{sub}</span>
        </div>
        {chip}
      </div>
      {children}
    </section>
  );
}

const chipClase = "rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap";

export function MisPagos({
  nombre,
  porFirmar,
  porCerrar,
  enCurso,
  anteriores,
  faltanDatos,
  principal,
}: {
  nombre: string;
  porFirmar: SemanaGuardada | null;
  porCerrar: SemanaEnVivo | null;
  enCurso: SemanaEnVivo;
  anteriores: SemanaGuardada[];
  faltanDatos: boolean;
  /** El Espacio 1: Oceans y ClickSi pagan por separado. En otro espacio hay un solo total. */
  principal: boolean;
}) {
  return (
    <>
      <header className="flex flex-col gap-1 bg-primario p-[18px] text-white">
        <span className="text-[13px] opacity-90">{nombre}</span>
        <b className="text-xl">Mis pagos</b>
      </header>
      <div className="flex flex-1 flex-col gap-3 p-3.5">
        {porFirmar?.detalle && (
          <Tarjeta titulo="Cierre de la semana" sub={rango(porFirmar.semana)} chip={<span className={`${chipClase} bg-[#fef3c7] text-[#8a4b08]`}>Por firmar</span>}>
            <Tiendas principal={principal} r={porFirmar.detalle} />
            <Fichas r={porFirmar.detalle} />
            <Conteos r={porFirmar.detalle} />
            <NotaYPago id={porFirmar.id} nota={porFirmar.nota} comprobantes={porFirmar.comprobantes} />
            {faltanDatos ? (
              <p className="m-0 rounded-[10px] bg-[#fef3c7] px-2.5 py-2 text-[13px] text-[#8a4b08]">Faltan tu nombre completo o tu cédula en el sistema: avísale a Despacho para poder firmar.</p>
            ) : (
              <VinculoPagos ruta={`/pagos/firmar?semana=${porFirmar.id}`} firma className="flex min-h-12 items-center justify-center rounded-xl bg-primario text-[15px] font-bold text-white no-underline">
                {principal ? "Firmar recibo de Oceans" : "Firmar recibo"}
              </VinculoPagos>
            )}
            <VinculoPagos ruta={`/pagos/detalle?semana=${porFirmar.semana}`} className="text-center text-[13px] text-primario">
              Ver el detalle día por día
            </VinculoPagos>
          </Tarjeta>
        )}

        {porCerrar && (
          <Tarjeta titulo="Semana pasada" sub={rango(porCerrar.jueves)} chip={<span className={`${chipClase} bg-primario-suave text-[#5b2386]`}>Despacho la está cerrando</span>}>
            <Tiendas principal={principal} r={porCerrar.resumen} />
            <Fichas r={porCerrar.resumen} />
            <Conteos r={porCerrar.resumen} />
            <NotaYPago id={porCerrar.id} nota={porCerrar.nota} comprobantes={porCerrar.comprobantes} />
            <span className="text-xs text-[#636363]">Cuando Despacho la cierre te llega aquí para firmar el recibo.</span>
            <VinculoPagos ruta={`/pagos/detalle?semana=${porCerrar.jueves}`} className="text-center text-[13px] text-primario">
              Ver el detalle día por día
            </VinculoPagos>
          </Tarjeta>
        )}

        <Tarjeta titulo="Semana en curso" sub={rango(enCurso.jueves)} chip={<span className={`${chipClase} bg-primario-suave text-[#5b2386]`}>Va sumando</span>}>
          <Tiendas principal={principal} r={enCurso.resumen} />
          <Fichas r={enCurso.resumen} />
          <Conteos r={enCurso.resumen} />
          <NotaYPago id={enCurso.id} nota={enCurso.nota} comprobantes={enCurso.comprobantes} />
          <span className="text-xs text-[#636363]">Solo cuentan los pedidos cerrados: entregados, cambios, retiros y fallidos con foto. Los pospuestos no se pagan.</span>
          <VinculoPagos ruta={`/pagos/detalle?semana=${enCurso.jueves}`} className="text-center text-[13px] text-primario">
            Ver el detalle día por día
          </VinculoPagos>
        </Tarjeta>

        {anteriores.length > 0 && (
          <>
            <span className="text-[11px] font-semibold tracking-wide text-[#636363]">SEMANAS ANTERIORES</span>
            {anteriores.map((s) => (
              <div key={s.id} className="flex flex-col gap-2 rounded-[14px] border border-[#e3e3e3] bg-white px-3.5 py-2.5">
                <div className="flex items-center justify-between gap-2">
                <span className="flex flex-col gap-0.5">
                  <b className="text-sm">{rango(s.semana)}</b>
                  <span className="text-xs text-[#636363]">
                    {principal ? `Oceans ${plata(s.totalOceans)} · ClickSi ${plata(s.totalClicksi)}` : plata(s.totalOceans)}
                  </span>
                  {s.estado === "firmada" ? (
                    <VinculoPagos ruta={`/pagos/recibo/${s.id}`} firma nueva className="text-[13px] font-semibold text-primario">
                      Ver mi recibo
                    </VinculoPagos>
                  ) : (
                    <VinculoPagos ruta={`/pagos/firmar?semana=${s.id}`} firma className="text-[13px] font-semibold text-primario">
                      Firmar recibo
                    </VinculoPagos>
                  )}
                </span>
                <span className={`${chipClase} ${s.estado === "firmada" ? "bg-[#dcfce7] text-[#15803d]" : "bg-[#fef3c7] text-[#8a4b08]"}`}>{s.estado === "firmada" ? "Firmado" : "Por firmar"}</span>
                </div>
                <NotaYPago id={s.id} nota={s.nota} comprobantes={s.comprobantes} />
                {s.detalle && (
                  <VinculoPagos ruta={`/pagos/detalle?semana=${s.semana}`} className="text-[13px] text-primario">
                    Ver el detalle día por día
                  </VinculoPagos>
                )}
              </div>
            ))}
          </>
        )}
      </div>
      <NavRepartidor activa="pagos" />
    </>
  );
}
