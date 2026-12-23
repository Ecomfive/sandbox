import { test } from "node:test";
import assert from "node:assert/strict";
import { NO_SE_CREO, PERSONA_COMPARTIDA, administradorDelEspacio, type QuienSoy } from "./cuentas";

const E1 = "e1", E2 = "e2";
const deCuenta = new Map([["solo1", new Set([E1])], ["solo2", new Set([E2])], ["ambos", new Set([E1, E2])]]);
function admin(espacio: string | null, yo: QuienSoy = { usuarioId: "solo2", adminPlataforma: false }) {
  const hechas: string[] = [];
  const hace = (n: string) => async (a: unknown) => (hechas.push(`${n}:${typeof a === "string" ? a : (a as { userId: string }).userId}`), { data: {}, error: null });
  const real = {
    getUserById: hace("ver"), updateUserById: hace("cambiar"), deleteUser: hace("borrar"), generateLink: hace("enlace"), createUser: hace("crear"),
    listUsers: async () => ({ data: { users: [...deCuenta.keys()].map((id) => ({ id })) }, error: null }),
    mfa: { listFactors: hace("factores"), deleteFactor: hace("quitar2p") },
  };
  return { hechas, a: administradorDelEspacio(real, { resolver: async () => espacio, quien: async () => yo, espaciosDe: async (ids) => (ids ? new Map([...deCuenta].filter(([k]) => ids.includes(k))) : deCuenta) }) };
}

test("a alguien de otro espacio no se le ve ni se le cambia nada, y contesta como si no existiera", async () => {
  const { a, hechas } = admin(E2);
  for (const r of [await a.getUserById("solo1"), await a.updateUserById("solo1", { password: "x" }), await a.deleteUser("solo1"), await a.mfa.deleteFactor({ id: "f", userId: "solo1" }), await a.mfa.listFactors({ userId: "solo1" })]) assert.equal(r.error.message, "User not found");
  assert.deepEqual(hechas, []);
});
test("a alguien que está en los dos se le ve, pero no se le cambia la clave, el correo ni los dos pasos (en ninguno de los dos sentidos)", async () => {
  for (const e of [E1, E2]) {
    const { a, hechas } = admin(e);
    await a.getUserById("ambos");
    for (const r of [await a.updateUserById("ambos", { password: "x" }), await a.deleteUser("ambos"), await a.mfa.deleteFactor({ id: "f", userId: "ambos" })]) assert.equal(r.error.message, PERSONA_COMPARTIDA);
    assert.deepEqual(hechas, ["ver:ambos"]);
  }
});
test("a la gente que es solo de su espacio la administra como siempre; quien administra la plataforma, también a la compartida", async () => {
  const uno = admin(E2);
  await uno.a.updateUserById("solo2", {});
  assert.deepEqual(uno.hechas, ["cambiar:solo2"]);
  const dos = admin(E1, { usuarioId: "jefe", adminPlataforma: true });
  await dos.a.updateUserById("ambos", {});
  assert.deepEqual(dos.hechas, ["cambiar:ambos"]);
});
test("cada quien cambia su propia clave aunque esté en varios espacios", async () => {
  const { a, hechas } = admin(E2, { usuarioId: "ambos", adminPlataforma: false });
  await a.updateUserById("ambos", { password: "x" });
  assert.deepEqual(hechas, ["cambiar:ambos"]);
});
test("crear una cuenta con un correo que ya existe en otro espacio no dice que existe", async () => {
  for (const message of ["A user with this email address has already been registered", "Database error"]) {
    const a = administradorDelEspacio({ createUser: async () => ({ data: { user: null }, error: { message } }) }, { resolver: async () => E2, quien: async () => ({ usuarioId: "solo2", adminPlataforma: false }), espaciosDe: async () => deCuenta });
    assert.equal((await a.createUser({ email: "x@x.test" })).error.message, NO_SE_CREO);
  }
});
test("la lista de cuentas trae solo las del espacio; sin espacio, ninguna; lo que no se usa queda cortado", async () => {
  assert.deepEqual((await admin(E2).a.listUsers()).data.users.map((u: { id: string }) => u.id), ["solo2", "ambos"]);
  assert.deepEqual((await admin(null).a.listUsers()).data.users, []);
  assert.ok((await admin(E1).a.generateLink("solo1")).error);
});
