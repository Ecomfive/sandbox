import assert from "node:assert/strict";
import { test } from "node:test";
import { canalDeCorreo, MOTIVO_SIN_CORREO } from "./canal-correo";

test("sin ninguna variable no hay canal y el motivo dice qué falta", () => {
  assert.equal(canalDeCorreo({}), null);
  assert.equal(canalDeCorreo({ SMTP_USER: "alguien@gmail.com" }), null);
  assert.equal(canalDeCorreo({ SMTP_PASS: "abcd" }), null);
  assert.match(MOTIVO_SIN_CORREO, /SMTP_USER/);
});

test("Resend manda si tiene clave, aunque también haya SMTP", () => {
  const c = canalDeCorreo({ RESEND_API_KEY: "re_123", SMTP_USER: "a@gmail.com", SMTP_PASS: "x" });
  assert.equal(c?.tipo, "resend");
  assert.equal(c && c.tipo === "resend" ? c.desde : "", "Ecomfive <onboarding@resend.dev>");
});

test("Gmail por SMTP: servidor y puerto por defecto, contraseña de aplicación sin espacios y remitente con el nombre", () => {
  const c = canalDeCorreo({ SMTP_USER: " jhokser@gmail.com ", SMTP_PASS: "abcd efgh ijkl mnop" });
  assert.deepEqual(c, { tipo: "smtp", host: "smtp.gmail.com", puerto: 465, usuario: "jhokser@gmail.com", clave: "abcdefghijklmnop", desde: "Ecomfive <jhokser@gmail.com>" });
});

test("el servidor, el puerto y el remitente se pueden cambiar; un puerto raro vuelve al 465", () => {
  const c = canalDeCorreo({ SMTP_USER: "a@b.com", SMTP_PASS: "x", SMTP_HOST: "smtp.ejemplo.com", SMTP_PORT: "587", SMTP_FROM: "Avisos <a@b.com>" });
  assert.ok(c && c.tipo === "smtp" && c.host === "smtp.ejemplo.com" && c.puerto === 587 && c.desde === "Avisos <a@b.com>");
  assert.equal(canalDeCorreo({ SMTP_USER: "a@b.com", SMTP_PASS: "x", SMTP_PORT: "abc" }) && (canalDeCorreo({ SMTP_USER: "a@b.com", SMTP_PASS: "x", SMTP_PORT: "abc" }) as { puerto: number }).puerto, 465);
});
