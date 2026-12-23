// Se carga antes que Next en la prueba de los dos espacios: el servidor solo puede hablar con este equipo. Cualquier intento de salir falla y queda anotado
// (la prueba usa datos inventados: nada debe llegar a Shopify, Meta, WhatsApp…, ni con claves falsas).
const net = require("node:net");
const { appendFileSync } = require("node:fs");
const conectar = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...a) {
  const o = Array.isArray(a[0]) ? a[0][0] : a[0];
  // La dirección de la base va dentro de la compilación: aquí se cambia el puerto para correr varias partes de la prueba a la vez.
  if (o && typeof o === "object" && String(o.port) === "54399" && process.env.PUERTO_BASE) o.port = Number(process.env.PUERTO_BASE);
  const host = o && typeof o === "object" ? o.host : typeof a[1] === "string" ? a[1] : undefined;
  if (host && !["127.0.0.1", "localhost", "::1"].includes(host)) {
    if (process.env.SALIDAS_LOG) appendFileSync(process.env.SALIDAS_LOG, `${host}\n`);
    process.nextTick(() => this.destroy(new Error(`salida bloqueada en la prueba: ${host}`)));
    return this;
  }
  return conectar.apply(this, a);
};
