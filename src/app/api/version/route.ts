import { NextResponse } from "next/server";
import { versionDelServidor } from "@/lib/version-nueva";

export const dynamic = "force-dynamic";

/** La versión publicada. No pide sesión ni lee la base: es el mismo dato que ya va en el HTML de cada página, también en la de entrar. */
export function GET() {
  return NextResponse.json({ version: versionDelServidor() }, { headers: { "Cache-Control": "no-store" } });
}
