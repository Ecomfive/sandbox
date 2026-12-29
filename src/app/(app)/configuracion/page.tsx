import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { createServiceClient } from "@/lib/supabase/server";
import { getPaisActual } from "@/lib/pais";
import { requireModulo } from "@/lib/auth";
import { tasasUsd } from "@/lib/moneda/tipo-cambio";
import { fulfillmentEnMoneda, monedasFulfillment, montoConMoneda, quienPagaFulfillment } from "@/lib/publicaciones/fulfillment-pais";
import type { FilaCuenta } from "../retiros/cuentas/def-cuentas";
import { TablaCuentasConfiguracion } from "../retiros/cuentas/tabla-cuentas";
import { TablaPlataformas } from "./tabla-plataformas";
import { TablaPaises } from "./tabla-paises";
import { UmbralesTipoCliente } from "./umbrales-tipo-cliente";
import { ConexionEffi } from "./conexion-effi";
import { ConexionLilibot } from "./conexion-lilibot";
import { AvisoInactividadConfig, type PersonaAviso } from "./aviso-inactividad";
import { LideresTareasConfig, type PersonaLider } from "./lideres-tareas";
import { DiasFestivosConfig, type PersonaFestivos } from "./dias-festivos";
import { aniosConFestivos } from "@/lib/festivos/datos";
import { AvisosComprasConfig } from "./avisos-compras";
import type { EventoAviso } from "@/lib/compras/llegadas-avisos";
import { llaveEffi } from "@/lib/effi/api";
import { tokenLilibot } from "@/lib/lilibot/api";

export const metadata = { title: "Configuración" };

export const dynamic = "force-dynamic";

export default async function ConfiguracionPage() {
  const usuario = await requireModulo("configuracion");
  const puedeEscribir = !usuario.modulosSoloLectura.includes("configuracion");
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);

  // `datos_binance` lo agrega la migración 0039: si todavía no existe, la consulta falla y se repite sin esa columna.
  const COLUMNAS_CUENTA = "id, numero, tipo, nombre, detalle, activa, comision_tipo, comision_porcentaje, comision_monto_fijo";
  const consultarCuentas = (columnas: string) =>
    supabase.from("cuentas_retiro").select(columnas).eq("pais_id", pais.id).order("creado_en", { ascending: false });

  const [{ data: paisPlataformas }, cuentasConBinance, { data: todosLosPaises }, { data: correlativos }, umbralesR, avisoR, lideresR, destinatariosR, personasComprasR, festivosR, enviosFestivosR] = await Promise.all([
    // `fulfillment` lo agrega la migración 0213 y `fulfillment_paga` la 0247: sin ellas, se repite sin esas columnas.
    supabase
      .from("pais_plataformas")
      .select("id, disponible_para_retiro, fulfillment, fulfillment_moneda, fulfillment_paga, plataformas(nombre)")
      .eq("pais_id", pais.id)
      .then((r) =>
        r.error
          ? supabase
              .from("pais_plataformas")
              .select("id, disponible_para_retiro, fulfillment, fulfillment_moneda, plataformas(nombre)")
              .eq("pais_id", pais.id)
              .then((r2) => (r2.error ? supabase.from("pais_plataformas").select("id, disponible_para_retiro, plataformas(nombre)").eq("pais_id", pais.id) : r2))
          : r,
      ),
    consultarCuentas(`${COLUMNAS_CUENTA}, datos_binance`),
    supabase.from("paises").select("id, codigo, nombre").order("nombre"),
    supabase.from("wms_compras_correlativo").select("clave, prefijo, ultimo"),
    // Umbrales del tipo de cliente del CRM (migración 0196). Sin ella, la sección no sale.
    supabase.from("crm_tipo_cliente_umbrales").select("pais_id, vip_desde, black_desde"),
    // A quién se le muestra el aviso de 5 minutos sin actividad (migración 0249). Sin ella, la sección no sale.
    supabase.from("perfiles").select("id, nombre, email, aviso_inactividad, roles(nombre)").eq("activo", true).order("nombre"),
    // Quién asigna tareas a otras personas además de los administradores (migración 0263). Sin ella, la sección no sale.
    supabase.from("perfiles").select("id, nombre, email, lider_tareas, roles(nombre)").eq("activo", true).order("nombre"),
    // Quién recibe los avisos de Llegada a Puerto y En Bodega de Compras (migración 0304). Sin ella, la sección no sale.
    supabase.from("compras_avisos_destinatarios").select("evento, perfil_id"),
    supabase.from("perfiles").select("id, nombre, email, roles(nombre)").eq("activo", true).order("nombre"),
    // Aviso de días festivos (migración 1038): el país de cada persona y a quién ya se le mandó el aviso del año. Sin ella, la sección no sale.
    supabase.from("perfiles").select("id, nombre, email, festivos_pais, roles(nombre)").eq("activo", true).order("nombre"),
    supabase.from("festivos_envios").select("perfil_id").eq("anio", aniosConFestivos().at(-1) ?? new Date().getFullYear()),
  ]);
  const marcadosAvisosCompras: Record<EventoAviso, string[]> = { llegada_puerto: [], llegada_bodega: [], pago_adelantado: [], novedad_servientrega: [], recepcion_corregida: [] };
  for (const d of (destinatariosR.data ?? []) as { evento: EventoAviso; perfil_id: string }[]) marcadosAvisosCompras[d.evento]?.push(d.perfil_id);
  const personasAvisosCompras = ((personasComprasR.data ?? []) as unknown as { id: string; nombre: string | null; email: string; roles: { nombre: string } | null }[]).map((p) => ({ id: p.id, nombre: p.nombre || p.email, rol: p.roles?.nombre ?? null }));
  const personasLider: PersonaLider[] | null = lideresR.error
    ? null
    : ((lideresR.data ?? []) as unknown as { id: string; nombre: string | null; email: string; lider_tareas: boolean; roles: { nombre: string } | null }[])
        .filter((p) => p.roles?.nombre !== "Admin")
        .map((p) => ({ id: p.id, nombre: p.nombre || p.email, rol: p.roles?.nombre ?? null, activo: p.lider_tareas }));
  const anioFestivos = aniosConFestivos().at(-1) ?? new Date().getFullYear();
  const enviadosFestivos = new Set(((enviosFestivosR.data ?? []) as { perfil_id: string }[]).map((e) => e.perfil_id));
  // El aviso es para el equipo principal: las asesoras de tienda no (17 dic 2026).
  const personasFestivos: PersonaFestivos[] | null = festivosR.error
    ? null
    : ((festivosR.data ?? []) as unknown as { id: string; nombre: string | null; email: string; festivos_pais: string | null; roles: { nombre: string } | null }[])
        .filter((p) => p.roles?.nombre !== "Asesora de tienda")
        .map((p) => ({ id: p.id, nombre: p.nombre || p.email, rol: p.roles?.nombre ?? null, pais: p.festivos_pais ?? "", enviado: enviadosFestivos.has(p.id) }));
  const personasAviso: PersonaAviso[] | null = avisoR.error
    ? null
    : ((avisoR.data ?? []) as unknown as { id: string; nombre: string | null; email: string; aviso_inactividad: boolean; roles: { nombre: string } | null }[]).map((p) => ({
        id: p.id,
        nombre: p.nombre || p.email,
        rol: p.roles?.nombre ?? null,
        activo: p.aviso_inactividad,
      }));
  const cuentas = (cuentasConBinance.error ? (await consultarCuentas(COLUMNAS_CUENTA)).data : cuentasConBinance.data) as unknown as
    | FilaCuenta[]
    | null;

  // El fulfillment va en la moneda en que lo factura cada plataforma (dólares o la del país); debajo se ve cuánto es en la otra (tipo de cambio del día).
  const monedas = monedasFulfillment(pais.codigo);
  const porUsd = monedas.length > 1 ? (await tasasUsd(supabase)).porUsd : {};
  const plataformas = ((paisPlataformas ?? []) as { id: string; disponible_para_retiro: boolean; fulfillment?: number | null; fulfillment_moneda?: string | null; fulfillment_paga?: string | null; plataformas: unknown }[])
    .map((pp) => {
      const fulfillment = pp.fulfillment === null || pp.fulfillment === undefined ? null : Number(pp.fulfillment);
      const moneda = pp.fulfillment_moneda ?? "USD";
      const otra = monedas.find((m) => m !== moneda) ?? null;
      // «PA»: a dólares; el código del país: a su moneda.
      const enOtra = fulfillment === null || otra === null ? null : fulfillmentEnMoneda(fulfillment, moneda, otra === "USD" ? "PA" : pais.codigo, porUsd);
      return {
        id: pp.id,
        disponible: pp.disponible_para_retiro,
        nombre: (pp.plataformas as { nombre: string } | null)?.nombre ?? "?",
        fulfillment,
        fulfillmentMoneda: moneda,
        fulfillmentEquivalente: enOtra === null || otra === null ? null : `≈ ${montoConMoneda(enOtra, otra)}`,
        fulfillmentPaga: quienPagaFulfillment(pp.fulfillment_paga),
      };
    })
    .sort((a, b) => a.nombre.localeCompare(b.nombre));

  return (
    <Pagina ancho="angosta" className="flex flex-col gap-6">
      <EncabezadoPagina titulo="Configuración del sistema" oculto />

      <div id="paises" className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold tracking-tight">Países</h2>
        <TablaPaises
          paises={((todosLosPaises ?? []) as { id: string; codigo: string; nombre: string }[]).map((p) => {
            const c = (correlativos ?? []).find((x) => x.clave === p.codigo);
            return { ...p, prefijo: (c?.prefijo as string | null) ?? null, ultimo: (c?.ultimo as number | undefined) ?? 0 };
          })}
          puedeEscribir={puedeEscribir}
        />
      </div>

      {!umbralesR.error && (
        <div id="tipo-cliente" className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold tracking-tight">Tipo de cliente del CRM (pedidos al mes)</h2>
          <UmbralesTipoCliente
            puedeEscribir={puedeEscribir}
            umbrales={((todosLosPaises ?? []) as { id: string; codigo: string; nombre: string }[]).map((p) => {
              const u = (umbralesR.data ?? []).find((x) => x.pais_id === p.id);
              return { paisId: p.id, codigo: p.codigo, nombre: p.nombre, vipDesde: Number(u?.vip_desde ?? 500), blackDesde: Number(u?.black_desde ?? 1000) };
            })}
          />
        </div>
      )}

      <div className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold tracking-tight">Plataformas de {pais.nombre}</h2>
        <TablaPlataformas plataformas={plataformas} paisId={pais.id} nombrePais={pais.nombre} monedas={monedas} puedeEscribir={puedeEscribir} />
      </div>

      {personasAviso && (
        <div id="aviso-inactividad" className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold tracking-tight">Aviso de inactividad</h2>
          <AvisoInactividadConfig personas={personasAviso} puedeEscribir={puedeEscribir} />
        </div>
      )}

      {!destinatariosR.error && (
        <div id="avisos-compras" className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold tracking-tight">Avisos a personas</h2>
          <AvisosComprasConfig personas={personasAvisosCompras} marcados={marcadosAvisosCompras} puedeEscribir={puedeEscribir} />
        </div>
      )}

      {personasFestivos && (
        <div id="dias-festivos" className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold tracking-tight">Días festivos</h2>
          <DiasFestivosConfig personas={personasFestivos} anio={anioFestivos} puedeEscribir={puedeEscribir} miId={usuario.id} />
        </div>
      )}

      {personasLider && (
        <div id="lideres-tareas" className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold tracking-tight">Líderes: asignan tareas</h2>
          <LideresTareasConfig personas={personasLider} puedeEscribir={puedeEscribir} />
        </div>
      )}

      <div id="effi" className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold tracking-tight">Conexión con Effi</h2>
        <ConexionEffi hayLlave={(await llaveEffi()) !== null} />
      </div>

      <div id="lilibot" className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold tracking-tight">Conexión con Lilibot</h2>
        <ConexionLilibot hayToken={(await tokenLilibot()) !== null} puedeEscribir={puedeEscribir} />
      </div>

      <div className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold tracking-tight">Cuentas de retiro</h2>
        <TablaCuentasConfiguracion
          cuentas={cuentas ?? []}
          paisId={pais.id}
          paisNombre={pais.nombre}
          puedeEscribir={puedeEscribir}
        />
      </div>
    </Pagina>
  );
}
