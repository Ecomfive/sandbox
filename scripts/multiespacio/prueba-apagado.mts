// Antes de publicar: la app con los espacios APAGADOS tiene que abrir todas sus pantallas como hoy, con la base de hoy (sin 1200–1208) y con la ya migrada.
// Uso (compilada igual que para prueba-dos-espacios.mts): CLAVE=… npx tsx scripts/multiespacio/prueba-apagado.mts <carpeta-de-migraciones> <carpeta-del-informe> <0|1>
/* eslint-disable @typescript-eslint/no-explicit-any */
import { spawn } from "node:child_process"; import { appendFileSync, readdirSync, rmSync, mkdirSync } from "node:fs"; import { join, relative, sep } from "node:path";
import { crearBaseConReintentos } from "./base-local.mjs"; import { crearServidor, USUARIO_PREVIEW as U } from "../preview/postgrest.mjs"; import { cookieSesion } from "../preview/sesion.mjs"; import { MODULOS } from "../../src/lib/modulos";
const [, , mig, sal, n] = process.argv; const PB = 54410 + Number(n), PA = 3210 + Number(n); mkdirSync(sal, { recursive: true }); for (const f of ["base.log", "next.log"]) rmSync(join(sal, f), { force: true });
const { db } = await crearBaseConReintentos(mig) as any; const q = async (s: string, p: any[] = []) => (await db.query(s, p)).rows;
await q("insert into auth.users(id,email) values ($1,$2)", [U.id, U.email]);
const rol = (await q("insert into roles(nombre) values ('Todo') returning id"))[0].id; for (const m of MODULOS) await q("insert into permisos_rol(rol_id,modulo) values ($1,$2) on conflict do nothing", [rol, m.clave]);
await q("insert into perfiles(id,email,nombre,rol_id,activo,primer_ingreso_en) values ($1,$2,'Prueba',$3,true,now())", [U.id, U.email, rol]);
const { servidor } = await crearServidor(db, { log: join(sal, "base.log"), clave: process.env.CLAVE!, puertoAnunciado: 54399 }); await new Promise<void>((r) => servidor.listen(PB, "127.0.0.1", r));
const app = spawn(process.execPath, ["--require", join(process.cwd(), "scripts/multiespacio/solo-local.cjs"), "node_modules/next/dist/bin/next", "start", "-p", String(PA), "-H", "127.0.0.1"], { env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54399", NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.CLAVE!, SUPABASE_SERVICE_ROLE_KEY: process.env.CLAVE!, PUERTO_BASE: String(PB), MULTIESPACIO_ACTIVO: "", MULTIESPACIO_CREAR: "" } });
for (const s of [app.stdout, app.stderr]) s.on("data", (d) => appendFileSync(join(sal, "next.log"), d));
for (let i = 0; i < 80 && !(await fetch(`http://127.0.0.1:${PA}/login`).then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 500));
const c = cookieSesion("http://127.0.0.1:54399"); const caminar = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? caminar(join(d, f.name)) : [join(d, f.name)]));
const X = "00000000-0000-4000-8000-0000000fa9a1"; const pags = [...new Set(caminar("src/app").filter((f) => /[\\/]page\.tsx$/.test(f)).map((f) => "/" + relative("src/app", f).split(sep).slice(0, -1).filter((p) => !/^\(.*\)$/.test(p)).map((p) => (p.startsWith("[") ? X : p)).join("/")))].sort();
const est = new Map<number, number>(); const mal: string[] = []; let i = 0;
await Promise.all([1, 2, 3, 4].map(async () => { while (i < pags.length) { const p = pags[i++]; try { const r = await fetch(`http://127.0.0.1:${PA}${p}`, { redirect: "manual", headers: { cookie: `${c.name}=${c.value}` }, signal: AbortSignal.timeout(30000) }); const t = await r.text(); est.set(r.status, (est.get(r.status) ?? 0) + 1); if (r.status >= 500 || (r.status === 200 && /__next_error__|data-dgst="\d+"/.test(t))) mal.push(`${p} ${r.status}`); if (/selector-espacio|Cambiar de espacio/.test(t)) mal.push(`${p} muestra el selector`); } catch (e) { mal.push(`${p} ${e}`); } } }));
console.log(pags.length, "páginas", [...est].map(([k, v]) => `${v} con ${k}`).join(", "), "| con error:", mal); app.kill(); process.exit(0);
