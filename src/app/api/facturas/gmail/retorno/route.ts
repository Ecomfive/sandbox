import { NextResponse, type NextRequest } from "next/server";
import { getUsuarioActual, motivoSinModulo } from "@/lib/auth";
import { quienConecta } from "@/lib/espacios/quien-conecta";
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
  const volver = (estado: string) => {
    const r = NextResponse.redirect(new URL(`/facturas-equipo?gmail=${estado}`, req.url));
    r.cookies.set(COOKIE_STATE_GMAIL, "", { httpOnly: true, secure: true, sameSite: "lax", path: "/api/facturas/gmail", maxAge: 0 });
    return r;
  };
  const usuario = await getUsuarioActual();
  if (!usuario) return NextResponse.redirect(new URL("/login", req.url));
  if (motivoSinModulo(usuario, "facturas-equipo", true)) return new NextResponse("No autorizado", { status: 403 });
  const cfg = configGmail();
  if (!cfg) return volver("sin-variables");
  const p = req.nextUrl.searchParams;
  if (p.get("error")) return volver("cancelado");
  const v = verificarStateGmail(p.get("state"), { usuarioId: quienConecta(usuario), nonceCookie: req.cookies.get(COOKIE_STATE_GMAIL)?.value, ahora: Date.now() }, cfg.clave);
  if (!v.ok) return volver("state-invalido");
  const codigo = p.get("code");
  if (!codigo || codigo.length > 1000) return volver("sin-codigo");
  let correo: string;
  try {
    const tokens = await intercambiarCodigoGmail(cfg, codigo);
    if (!tokens.alcances.includes(ALCANCE_GMAIL)) return volver("sin-permiso");
    correo = await correoDeLaCuenta(tokens.accessToken);
    const g = await guardarConexionGmail(createServiceClient(), cfg, usuario.id, correo, tokens, inicioHistorial());
    if (g.error) return volver(g.error === CORREO_DE_OTRA_PERSONA ? "de-otra-persona" : "error");
  } catch {
    return volver("error");
  }
  await registrarAuditoria({ accion: "conectar_correo_facturas", entidad: "fac_gmail", entidadId: usuario.id, detalle: `Conectó ${correo} (solo lectura de facturas)` });
  return volver("conectado");
}
