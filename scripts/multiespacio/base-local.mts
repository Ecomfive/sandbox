// Base PGlite desechable con TODAS las migraciones, tolerante al orden: la numeración del repo tiene dos series (0xxx y 09xx/10xx) y algunas
// migraciones viejas (0276…0307) usan tablas que crea la 0909; en producción se corrieron en otro orden que el alfabético. Aquí se
// reintentan las que fallan hasta que ninguna avance. Lo que siga fallando se informa (no se esconde).
/* eslint-disable @typescript-eslint/no-explicit-any */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cargarPGlite } from "../preview/pglite.mjs";
import { STUBS } from "../preview/base.mjs";

/** Los roles como en Supabase: PostgREST entra como `authenticator` y pasa a `service_role`, que se salta las reglas (RLS) y tiene permiso en todo lo nuevo. */
const ROLES_SUPABASE = `
create role authenticator noinherit login;
alter role service_role bypassrls;
grant anon, authenticated, service_role to authenticator;
grant usage on schema public, auth to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;
create table if not exists auth.sessions(id uuid primary key default gen_random_uuid(), user_id uuid);
create table if not exists auth.refresh_tokens(id bigserial primary key, user_id text);
`;

/**
 * Una migración que primero comprueba datos reales («raise exception» si un producto no es el esperado) no puede correr en una base vacía: se aplica sin ese bloque, en su mismo
 * lugar, para que sus tablas y funciones existan (22 dic 2026: la 1074 creaba una tabla que las pruebas no veían). Devuelve si así corrió.
 */
async function sinComprobarDatos(db: any, sql: string): Promise<boolean> {
  const resto = sql.replace(/^do \$\$[\s\S]*?^end;?\s*\$\$;/gim, (b) => (/raise exception/i.test(b) ? "" : b));
  if (resto === sql) return false;
  return db.exec(resto.replace(/^\uFEFF/, "")).then(() => true, () => false);
}

export async function crearBaseConReintentos(dirMigraciones: string, dirDatos?: string) {
  const PGlite = await cargarPGlite();
  // Armarla tarda medio minuto: se guarda en la carpeta temporal del sistema con una huella de TODAS las migraciones; si cambia una letra, se arma de nuevo.
  const huella = createHash("sha256").update(`3${STUBS}${ROLES_SUPABASE}`);
  for (const f of readdirSync(dirMigraciones).filter((x) => /^\d{4}_.*\.sql$/.test(x)).sort()) huella.update(f).update(readFileSync(join(dirMigraciones, f)));
  const guardada = join(tmpdir(), "multiespacio-base", `${huella.digest("hex").slice(0, 24)}.tar`);
  if (!dirDatos && existsSync(guardada) && existsSync(`${guardada}.json`)) {
    const lista = new PGlite({ loadDataDir: new Blob([readFileSync(guardada)]) });
    await lista.waitReady;
    return { db: lista, ...(JSON.parse(readFileSync(`${guardada}.json`, "utf8")) as { ordenAplicado: string[]; fallas: string[] }) };
  }
  const db = new PGlite(dirDatos);
  await db.exec(STUBS);
  await db.exec(ROLES_SUPABASE);
  let pendientes = readdirSync(dirMigraciones).filter((x) => /^\d{4}_.*\.sql$/.test(x)).sort();
  const orden: string[] = [];
  let ultimoError = new Map<string, string>();
  for (let pasada = 1; pasada <= 6 && pendientes.length > 0; pasada++) {
    const fallan: string[] = [];
    ultimoError = new Map();
    for (const f of pendientes) {
      try {
        await db.exec(readFileSync(join(dirMigraciones, f), "utf8").replace(/^﻿/, ""));
        orden.push(f);
      } catch (e: any) {
        if (await sinComprobarDatos(db, readFileSync(join(dirMigraciones, f), "utf8"))) {
          orden.push(f);
          continue;
        }
        fallan.push(f);
        ultimoError.set(f, String(e.message).split("\n")[0].slice(0, 200));
      }
    }
    if (fallan.length === pendientes.length) {
      pendientes = fallan;
      break;
    }
    pendientes = fallan;
  }
  const resultado = { ordenAplicado: orden, fallas: pendientes.map((f) => `${f}: ${ultimoError.get(f)}`) };
  if (!dirDatos) {
    mkdirSync(join(tmpdir(), "multiespacio-base"), { recursive: true });
    const parcial = `${guardada}.${process.pid}`;
    writeFileSync(parcial, Buffer.from(await (await db.dumpDataDir("none")).arrayBuffer()));
    writeFileSync(`${guardada}.json`, JSON.stringify(resultado));
    try {
      renameSync(parcial, guardada);
    } catch (e) {
      // Windows no deja reemplazarla si otra prueba la acaba de guardar o la está leyendo: es la misma (el nombre sale del contenido), se queda esa.
      rmSync(parcial, { force: true });
      if (!existsSync(guardada)) throw e;
    }
  }
  return { db, ...resultado };
}
