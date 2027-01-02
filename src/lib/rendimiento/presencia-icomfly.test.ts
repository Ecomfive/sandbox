import assert from "node:assert/strict";
import test from "node:test";
import { enlazarPresentes, INTERVALO_PRESENCIA_MIN, leerConectados, leerPresentes, minutoDeConsulta, minutosDePresencia, normalizarNombre } from "./presencia-icomfly";

test("de la respuesta del conector solo salen los correos, en minúsculas y sin repetir", () => {
  const r = leerConectados({ total: 3, empleados: [{ user_id: 1, nombre: "Ana", email: " Ana@Correo.com ", rol: "agent", ultimo_heartbeat: "x" }, { email: "ana@correo.com" }, { email: "otra@correo.com" }] });
  assert.deepEqual(r, ["ana@correo.com", "otra@correo.com"]);
});

test("lo que no es un correo o no viene en la forma esperada se ignora", () => {
  assert.deepEqual(leerConectados(null), []);
  assert.deepEqual(leerConectados({ empleados: "no" }), []);
  assert.deepEqual(leerConectados({ empleados: [{ email: 5 }, { email: "sin-arroba" }, { nombre: "x" }, null, { email: "a@b" }] }), []);
  assert.deepEqual(leerConectados({ empleados: [{ email: `${"a".repeat(200)}@b.com` }] }), []);
});

test("el minuto de una consulta lleva los segundos en cero", () => {
  assert.equal(minutoDeConsulta(new Date("2027-01-02T15:04:37.912Z")), "2027-01-02T15:04:00.000Z");
});

test("los minutos de presencia cuentan un intervalo por consulta distinta, también con dos tiendas en el mismo minuto", () => {
  assert.equal(minutosDePresencia([]), 0);
  assert.equal(minutosDePresencia([{ minuto: "2027-01-02T15:00:00.000Z" }, { minuto: "2027-01-02T15:05:00.000Z" }]), 2 * INTERVALO_PRESENCIA_MIN);
  assert.equal(minutosDePresencia([{ minuto: "2027-01-02T15:00:00.000Z" }, { minuto: "2027-01-02T15:00:00.000Z" }]), INTERVALO_PRESENCIA_MIN);
});

test("de la respuesta del conector salen el correo y el nombre, sin repetir correos", () => {
  const r = leerPresentes({ empleados: [{ nombre: " Ana Pérez ", email: "ANA@correo.com", rol: "agent" }, { nombre: "Otra", email: "ana@correo.com" }, { email: "sin@nombre.com" }, { nombre: 5, email: "n@n.com" }] });
  assert.deepEqual(r, [{ correo: "ana@correo.com", nombre: "Ana Pérez" }, { correo: "sin@nombre.com", nombre: null }, { correo: "n@n.com", nombre: null }]);
});

test("el nombre se compara sin tildes, mayúsculas ni espacios de más", () => {
  assert.equal(normalizarNombre("  Jesús   ESCALONA "), "jesus escalona");
  assert.equal(normalizarNombre("Luis Meléndez"), normalizarNombre("luis melendez"));
  assert.equal(normalizarNombre("Ñandú-Pérez"), "nandu perez");
});

const perfiles = [
  { id: "p1", email: "jesus@sistema.com", nombre: "Jesus Escalona" },
  { id: "p2", email: "wilmer@sistema.com", nombre: "Wilmer Montilla" },
  { id: "p3", email: "maria@sistema.com", nombre: "María" },
  { id: "p4", email: "a@sistema.com", nombre: "Carlos Ruiz" },
  { id: "p5", email: "b@sistema.com", nombre: "carlos ruiz" },
  { id: "p6", email: null, nombre: null },
];

test("se enlaza por el correo y, si el correo no es de nadie, por el mismo nombre completo", () => {
  const r = enlazarPresentes(
    [
      { correo: "wilmer@sistema.com", nombre: "otro nombre" },
      { correo: "escalona.personal@gmail.com", nombre: "Jesús Escalona" },
    ],
    perfiles,
  );
  assert.deepEqual(r.ids.sort(), ["p1", "p2"]);
  assert.equal(r.porNombre, 1);
});

test("el nombre no basta si es de una sola palabra, si no coincide o si lo llevan dos usuarios", () => {
  const r = enlazarPresentes(
    [
      { correo: "x@gmail.com", nombre: "María" },
      { correo: "y@gmail.com", nombre: "Carlos Ruiz" },
      { correo: "z@gmail.com", nombre: "Desconocido Total" },
      { correo: "w@gmail.com", nombre: null },
    ],
    perfiles,
  );
  assert.deepEqual(r, { ids: [], porNombre: 0 });
});

test("una persona enlazada por el correo no se cuenta otra vez por el nombre", () => {
  const r = enlazarPresentes(
    [
      { correo: "jesus@sistema.com", nombre: "Jesus Escalona" },
      { correo: "otro@gmail.com", nombre: "Jesús Escalona" },
    ],
    perfiles,
  );
  assert.deepEqual(r, { ids: ["p1"], porNombre: 0 });
});
