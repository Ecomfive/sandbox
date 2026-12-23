import { NextResponse, type NextRequest } from "next/server";
import { getUsuarioActual, motivoSinModulo } from "@/lib/auth";
import { quienConecta } from "@/lib/espacios/quien-conecta";
import { configGmail } from "@/lib/finanzas/facturas-gmail";
import { COOKIE_STATE_GMAIL, firmarStateGmail, MINUTOS_STATE_GMAIL, nuevoNonceGmail, urlAutorizacionGmail } from "@/lib/finanzas/facturas-gmail-oauth";

export const dynamic = "force-dynamic";

/**
 * «Conectar mi correo» (Facturas del equipo): quien puede modificar `facturas-equipo` conecta SU Gmail. Con `?otro=1`
 * («Agregar otro correo») Google pide elegir la cuenta en vez de proponer la de la persona. Arma un `state`
 * firmado (persona + número de una vez + vencimiento), deja el número en una cookie httpOnly y manda a la pantalla de Google.
 */
export async function GET(req: NextRequest) {
  const usuario = await getUsuarioActual();
  if (!usuario) return NextResponse.redirect(new URL("/login", req.url));
  if (motivoSinModulo(usuario, "facturas-equipo", true)) return new NextResponse("No autorizado", { status: 403 });
  const cfg = configGmail();
  if (!cfg) return NextResponse.redirect(new URL("/facturas-equipo?gmail=sin-variables", req.url));
  const nonce = nuevoNonceGmail();
  const state = firmarStateGmail({ usuarioId: quienConecta(usuario), nonce, vence: Date.now() + MINUTOS_STATE_GMAIL * 60_000 }, cfg.clave);
  const otro = req.nextUrl.searchParams.get("otro") === "1";
  const r = NextResponse.redirect(urlAutorizacionGmail(cfg, state, otro ? null : usuario.email));
  r.cookies.set(COOKIE_STATE_GMAIL, nonce, { httpOnly: true, secure: true, sameSite: "lax", path: "/api/facturas/gmail", maxAge: MINUTOS_STATE_GMAIL * 60 });
  return r;
}
