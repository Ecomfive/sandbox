import { NextResponse, type NextRequest } from "next/server";
import { getUsuarioActual, motivoSinModulo } from "@/lib/auth";
import { guardarBuzon } from "@/lib/conciliacion/correo-bancos-servidor";
import { MODULO_CONTROL } from "@/lib/conciliacion/personas-bancos";
import { paraBancos, quienConecta } from "@/lib/espacios/quien-conecta";
import { registrarAuditoria } from "@/lib/auditoria";
import { configGmail, CORREO_DE_OTRA_PERSONA, correoDeLaCuenta, guardarConexionGmail, intercambiarCodigoGmail } from "@/lib/finanzas/facturas-gmail";
import { ALCANCE_GMAIL, COOKIE_STATE_GMAIL, verificarStateGmail } from "@/lib/finanzas/facturas-gmail-oauth";
import { inicioHistorial } from "@/lib/finanzas/facturas-procesar";
import { createServiceClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * Retorno de la autorización de Google: verifica la sesión, el permiso y el `state` (firma, vencimiento, persona y la cookie
 * de este navegador), cambia el código por los tokens, lee el correo de la cuenta y guarda todo cifrado. Nunca devuelve tokens.
 */
export async function GET(req: NextRequest) {
  let bancos = false;
  const volver = (estado: string) => {
    const r = NextResponse.redirect(new URL(`${bancos ? "/conciliacion-bancaria/control?correo" : "/facturas-equipo?gmail"}=${estado}`, req.url));
    r.cookies.set(COOKIE_STATE_GMAIL, "", { httpOnly: true, secure: true, sameSite: "lax", path: "/api/facturas/gmail", maxAge: 0 });
    return r;
  };
  const usuario = await getUsuarioActual();
  if (!usuario) return NextResponse.redirect(new URL("/login", req.url));
  const cfg = configGmail();
  const p = req.nextUrl.searchParams;
  const nonceCookie = req.cookies.get(COOKIE_STATE_GMAIL)?.value;
  const quien = quienConecta(usuario);
  // El `state` firmado dice si el permiso se pidió para los bancos; el permiso de la persona se revisa para eso mismo.
  bancos = !!cfg && verificarStateGmail(p.get("state"), { usuarioId: paraBancos(quien), nonceCookie, ahora: Date.now() }, cfg.clave).ok;
  if (motivoSinModulo(usuario, bancos ? MODULO_CONTROL : "facturas-equipo", true)) return new NextResponse("No autorizado", { status: 403 });
  if (!cfg) return volver("sin-variables");
  if (p.get("error")) return volver("cancelado");
  const v = verificarStateGmail(p.get("state"), { usuarioId: bancos ? paraBancos(quien) : quien, nonceCookie, ahora: Date.now() }, cfg.clave);
  if (!v.ok) return volver("state-invalido");
  const codigo = p.get("code");
  if (!codigo || codigo.length > 1000) return volver("sin-codigo");
  let correo: string;
  try {
    const tokens = await intercambiarCodigoGmail(cfg, codigo);
    if (!tokens.alcances.includes(ALCANCE_GMAIL)) return volver("sin-permiso");
    correo = await correoDeLaCuenta(tokens.accessToken);
    if (bancos) {
      const b = await guardarBuzon(createServiceClient(), cfg, { id: usuario.id, nombre: usuario.nombre || usuario.email || "—" }, correo, tokens);
      if (b.error) return volver("error");
      await registrarAuditoria({ accion: "conectar_correo_bancos", entidad: "bancos", detalle: `Conectó ${correo} (solo lectura)` });
      return volver("conectado");
    }
    const g = await guardarConexionGmail(createServiceClient(), cfg, usuario.id, correo, tokens, inicioHistorial());
    if (g.error) return volver(g.error === CORREO_DE_OTRA_PERSONA ? "de-otra-persona" : "error");
  } catch {
    return volver("error");
  }
  await registrarAuditoria({ accion: "conectar_correo_facturas", entidad: "fac_gmail", entidadId: usuario.id, detalle: `Conectó ${correo} (solo lectura de facturas)` });
  return volver("conectado");
}
