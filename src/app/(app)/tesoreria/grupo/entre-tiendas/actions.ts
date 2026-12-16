"use server";

// Cuentas entre tiendas de una misma empresa (16 dic 2026, pedido de María José; migración 1036): anotar lo que una tienda
// pagó por otra, compensar las dos deudas de un par y saldar lo que quede con una transferencia real, que deja dos
// movimientos en el libro para conciliarlos con el banco.

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { exigirAcceso } from "@/lib/seguridad/exigir-acceso";
import { hoyPanama } from "@/lib/af4/fecha";
import { createServiceClient } from "@/lib/supabase/server";
import {
  ORIGEN_LIBRO_TIENDAS,
  TIPO_TRANSFERENCIA_ENVIADA,
  TIPO_TRANSFERENCIA_RECIBIDA,
  renglonesCompensacion,
  revisarCargo,
  revisarTransferencia,
  saldoDelPar,
} from "@/lib/finanzas/cuentas-tiendas";
import { cargarEntreTiendas, SIN_MIGRACION_1036 } from "./datos";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const usd = (v: number) => `US$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

async function exigir(libro = false) {
  const a = await exigirAcceso({ modulo: "tesoreria", escritura: true, todaLaEmpresa: true });
  if (!a.usuario) return { error: a.error ?? "Sin acceso." } as const;
  if (libro) {
    const l = await exigirAcceso({ modulo: "libro-movimientos", escritura: true, todaLaEmpresa: true });
    if (!l.usuario) return { error: "Para saldar con una transferencia también necesitas poder modificar el Libro de movimientos." } as const;
  }
  return { usuario: a.usuario } as const;
}

/** Las dos tiendas, leídas de la base: deben existir y ser de la misma empresa. */
async function parDeTiendas(x: unknown, y: unknown) {
  if (typeof x !== "string" || typeof y !== "string" || !UUID.test(x) || !UUID.test(y) || x === y) return { error: "Elige dos tiendas distintas." } as const;
  const datos = await cargarEntreTiendas(createServiceClient());
  if ("error" in datos) return datos;
  const a = datos.tiendas.find((t) => t.id === x);
  const b = datos.tiendas.find((t) => t.id === y);
  if (!a || !b) return { error: "Esa tienda no existe o no está activa." } as const;
  if (a.entidadId !== b.entidadId) return { error: "Son de empresas distintas: eso va en Préstamos del grupo." } as const;
  return { a, b, datos } as const;
}

function revalidar() {
  revalidatePath("/tesoreria/grupo/entre-tiendas");
  revalidatePath("/libro-movimientos");
}

/** Anota a mano que una tienda pagó algo de otra. */
export async function registrarCargoTiendas(formData: FormData): Promise<{ error?: string }> {
  try {
    const acc = await exigir();
    if ("error" in acc) return { error: acc.error };
    const par = await parDeTiendas(formData.get("acreedor"), formData.get("deudor"));
    if ("error" in par) return { error: par.error };
    const v = revisarCargo(par.a.id, par.b.id, formData.get("monto"), formData.get("concepto"));
    if ("error" in v) return v;
    const fecha = String(formData.get("fecha") ?? "");
    if (!FECHA.test(fecha)) return { error: "Elige la fecha." };
    const { error } = await createServiceClient().from("fin_tiendas_cuentas").insert({
      entidad_id: par.a.entidadId,
      acreedor_unidad_id: par.a.id,
      deudor_unidad_id: par.b.id,
      tipo: "cargo",
      fecha,
      monto: v.monto,
      concepto: v.concepto,
      origen: "manual",
      creado_por: acc.usuario.id,
      creado_por_nombre: acc.usuario.nombre || acc.usuario.email,
    });
    if (error) return { error: SIN_MIGRACION_1036 };
    await registrarAuditoria({ accion: "cargo_entre_tiendas", entidad: "fin_tiendas_cuentas", detalle: `${par.a.nombre} pagó ${usd(v.monto)} de ${par.b.nombre}: ${v.concepto}` });
    revalidar();
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo guardar." };
  }
}

/** Cruza las dos deudas de un par por lo menor de las dos (un renglón en cada sentido, del mismo grupo). */
export async function compensarTiendas(x: string, y: string): Promise<{ error?: string; monto?: number }> {
  try {
    const acc = await exigir();
    if ("error" in acc) return { error: acc.error };
    const par = await parDeTiendas(x, y);
    if ("error" in par) return { error: par.error };
    const s = saldoDelPar(par.datos.movs, par.a.id, par.b.id);
    const renglones = renglonesCompensacion(s);
    if (!renglones.length) return { error: "No hay nada que compensar: solo una de las dos tiendas debe." };
    const grupo = crypto.randomUUID();
    const nombre = (id: string) => (id === par.a.id ? par.a.nombre : par.b.nombre);
    const { error } = await createServiceClient()
      .from("fin_tiendas_cuentas")
      .insert(
        renglones.map((r) => ({
          entidad_id: par.a.entidadId,
          acreedor_unidad_id: r.acreedor,
          deudor_unidad_id: r.deudor,
          tipo: "compensacion",
          fecha: hoyPanama(),
          monto: r.monto,
          concepto: `Compensación entre ${par.a.nombre} y ${par.b.nombre}`,
          grupo,
          origen: "sistema",
          creado_por: acc.usuario.id,
          creado_por_nombre: acc.usuario.nombre || acc.usuario.email,
        })),
      );
    if (error) return { error: `No se pudo compensar: ${error.message}` };
    await registrarAuditoria({ accion: "compensar_entre_tiendas", entidad: "fin_tiendas_cuentas", detalle: `${nombre(s.a)} y ${nombre(s.b)} cruzaron ${usd(s.compensable)}` });
    revalidar();
    return { monto: s.compensable };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo compensar." };
  }
}

/**
 * Salda lo que se deben con una transferencia real: primero compensa (si las dos se deben), después anota la
 * transferencia y crea en el libro el movimiento que sale de la cuenta de quien debe y el que entra en la de quien
 * cobra, para conciliarlos con el banco.
 */
export async function saldarTiendas(x: string, y: string, fecha: string, monto: unknown, cuentaSale: unknown, cuentaEntra: unknown): Promise<{ error?: string }> {
  try {
    const acc = await exigir(true);
    if ("error" in acc) return { error: acc.error };
    if (typeof fecha !== "string" || !FECHA.test(fecha)) return { error: "Elige la fecha de la transferencia." };
    const par = await parDeTiendas(x, y);
    if ("error" in par) return { error: par.error };
    const s0 = saldoDelPar(par.datos.movs, par.a.id, par.b.id);
    const v = revisarTransferencia(s0, monto, cuentaSale, cuentaEntra);
    if ("error" in v) return v;
    const cuentas = new Map(par.datos.cuentas.map((c) => [c.id, c]));
    if (!cuentas.has(String(cuentaSale)) || !cuentas.has(String(cuentaEntra))) return { error: "Esa cuenta no existe o no está activa." };
    const supabase = createServiceClient();
    const quien = acc.usuario.nombre || acc.usuario.email;
    if (s0.compensable > 0) {
      const c = await compensarTiendas(par.a.id, par.b.id);
      if (c.error) return { error: c.error };
    }
    const deudor = s0.debe!;
    const acreedor = s0.aQuien!;
    const nombre = (id: string) => (id === par.a.id ? par.a.nombre : par.b.nombre);
    const { data: tipos } = await supabase.from("fin_tipos").select("id, nombre").in("nombre", [TIPO_TRANSFERENCIA_ENVIADA, TIPO_TRANSFERENCIA_RECIBIDA]);
    const tipoSale = tipos?.find((t) => t.nombre === TIPO_TRANSFERENCIA_ENVIADA)?.id;
    const tipoEntra = tipos?.find((t) => t.nombre === TIPO_TRANSFERENCIA_RECIBIDA)?.id;
    if (!tipoSale || !tipoEntra) return { error: SIN_MIGRACION_1036 };
    const { data: renglon, error: e1 } = await supabase
      .from("fin_tiendas_cuentas")
      .insert({
        entidad_id: par.a.entidadId,
        acreedor_unidad_id: acreedor,
        deudor_unidad_id: deudor,
        tipo: "transferencia",
        fecha,
        monto: v.monto,
        concepto: `Transferencia de ${nombre(deudor)} a ${nombre(acreedor)}`,
        origen: "manual",
        creado_por: acc.usuario.id,
        creado_por_nombre: quien,
      })
      .select("id")
      .single();
    if (e1 || !renglon) return { error: `No se pudo anotar la transferencia: ${e1?.message ?? ""}` };
    const base = {
      periodo: `${fecha.slice(0, 7)}-01`,
      fecha_registro: hoyPanama(),
      fecha_servicio: fecha,
      fecha_pago: fecha,
      monto: v.monto,
      en_eerr: false,
      en_flujo: true,
      origen: ORIGEN_LIBRO_TIENDAS,
      creado_por: acc.usuario.id,
    };
    const { data: movs, error: e2 } = await supabase
      .from("fin_movimientos")
      .insert([
        { ...base, unidad_id: deudor, tipo_id: tipoSale, cuenta_id: String(cuentaSale), descripcion: `Transferencia a ${nombre(acreedor)} (cuenta entre tiendas)`, origen_clave: `tiendas:${renglon.id}:sale` },
        { ...base, unidad_id: acreedor, tipo_id: tipoEntra, cuenta_id: String(cuentaEntra), descripcion: `Transferencia de ${nombre(deudor)} (cuenta entre tiendas)`, origen_clave: `tiendas:${renglon.id}:entra` },
      ])
      .select("id, origen_clave");
    if (e2 || !movs || movs.length !== 2) {
      await supabase.from("fin_tiendas_cuentas").delete().eq("id", renglon.id);
      return { error: e2?.message.includes("está cerrado") ? e2.message : `No se pudo crear la transferencia en el libro: ${e2?.message ?? ""}` };
    }
    const sale = movs.find((m) => String(m.origen_clave).endsWith(":sale"))!.id;
    const entra = movs.find((m) => String(m.origen_clave).endsWith(":entra"))!.id;
    await supabase.from("fin_tiendas_cuentas").update({ mov_sale_id: sale, mov_entra_id: entra }).eq("id", renglon.id);
    await registrarAuditoria({
      accion: "transferencia_entre_tiendas",
      entidad: "fin_tiendas_cuentas",
      entidadId: renglon.id as string,
      detalle: `${nombre(deudor)} le transfirió ${usd(v.monto)} a ${nombre(acreedor)} (${cuentas.get(String(cuentaSale))!.nombre} → ${cuentas.get(String(cuentaEntra))!.nombre})`,
    });
    revalidar();
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo saldar." };
  }
}

/** Quita un renglón: un cargo a mano, una compensación (sus dos renglones) o una transferencia (y sus movimientos del libro). */
export async function quitarRenglonTiendas(id: string): Promise<{ error?: string }> {
  try {
    const acc = await exigir();
    if ("error" in acc) return { error: acc.error };
    if (typeof id !== "string" || !UUID.test(id)) return { error: "Renglón inválido." };
    const supabase = createServiceClient();
    const { data: r, error } = await supabase.from("fin_tiendas_cuentas").select("id, tipo, origen, grupo, monto, concepto, mov_sale_id, mov_entra_id").eq("id", id).maybeSingle();
    if (error) return { error: SIN_MIGRACION_1036 };
    if (!r) return { error: "Ese renglón ya no existe." };
    if (r.origen === "libro") return { error: "Este cargo viene del libro: se quita en el movimiento, en «Quién lo pagó»." };
    if (r.tipo === "transferencia") {
      const libro = await exigirAcceso({ modulo: "libro-movimientos", escritura: true, todaLaEmpresa: true });
      if (!libro.usuario) return { error: "Quitar una transferencia borra sus movimientos del libro: necesitas poder modificar el Libro." };
      const movs = [r.mov_sale_id, r.mov_entra_id].filter((x): x is string => !!x);
      if (movs.length) {
        const { data: conc } = await supabase.from("conc_pares").select("id").in("movimiento_id", movs).eq("estado", "confirmado").limit(1);
        if (conc?.length) return { error: "La transferencia ya está conciliada con el banco: primero reabre esa línea en Conciliación." };
        const { error: e } = await supabase.from("fin_movimientos").delete().in("id", movs);
        if (e) return { error: e.message.includes("está cerrado") ? e.message : `No se pudieron quitar sus movimientos del libro: ${e.message}` };
      }
    }
    const borrar = r.tipo === "compensacion" && r.grupo ? supabase.from("fin_tiendas_cuentas").delete().eq("grupo", r.grupo) : supabase.from("fin_tiendas_cuentas").delete().eq("id", id);
    const { error: e3 } = await borrar;
    if (e3) return { error: e3.message };
    await registrarAuditoria({ accion: "quitar_renglon_entre_tiendas", entidad: "fin_tiendas_cuentas", entidadId: id, detalle: `${String(r.tipo)} · ${usd(Number(r.monto))} · ${String(r.concepto ?? "")}` });
    revalidar();
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo quitar." };
  }
}
