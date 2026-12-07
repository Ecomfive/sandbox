import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { appDelAviso, diasRelleno, firmaShopifyValida, saludConexion } from "./shopify-webhook";

const firma = (c: string, s: string) => createHmac("sha256", s).update(c).digest("base64");

test("firma de Shopify", () => {
  assert.equal(firmaShopifyValida("{}", firma("{}", "k"), "k"), true);
  assert.equal(firmaShopifyValida("{}", firma("{}", "otro"), "k"), false);
  assert.equal(firmaShopifyValida("{}", firma("{}", "k"), undefined), false);
  assert.equal(firmaShopifyValida("{}", null, "k"), false);
  assert.equal(firmaShopifyValida("{}x", firma("{}", "k"), "k"), false);
});

test("cada aviso se ata a la app fijada a su dominio, sin secreto compartido (auditoría de seguridad, 7 dic 2026)", () => {
  const apps = [
    { tienda: "KENKU", dominio: "kenku.myshopify.com", clientSecret: "secreto-k" },
    { tienda: "NUVO PAN", dominio: "nuvo.myshopify.com", clientSecret: "secreto-n" },
  ];
  const c = '{"name":"#1001"}';
  // Firma con el secreto de su propia app: entra y la tienda es la de esa app.
  const ok = appDelAviso("Kenku.myshopify.com", c, firma(c, "secreto-k"), apps);
  assert.equal(ok.ok && ok.app.tienda, "KENKU");
  // Firma de otra tienda con el dominio de Kenku: no entra (una tienda no escribe en otra).
  assert.deepEqual(appDelAviso("kenku.myshopify.com", c, firma(c, "secreto-n"), apps), { ok: false, motivo: "firma_invalida" });
  // Un dominio sin app propia no entra aunque firme con un secreto compartido de antes.
  assert.deepEqual(appDelAviso("otra.myshopify.com", c, firma(c, "compartido"), apps), { ok: false, motivo: "dominio_desconocido" });
  assert.deepEqual(appDelAviso("", c, firma(c, "secreto-k"), apps), { ok: false, motivo: "dominio_invalido" });
  assert.deepEqual(appDelAviso("evil.com", c, firma(c, "secreto-k"), apps), { ok: false, motivo: "dominio_invalido" });
  // Sin firma, o con el cuerpo cambiado: no entra.
  assert.deepEqual(appDelAviso("kenku.myshopify.com", c, null, apps), { ok: false, motivo: "firma_invalida" });
  assert.deepEqual(appDelAviso("kenku.myshopify.com", c + " ", firma(c, "secreto-k"), apps), { ok: false, motivo: "firma_invalida" });
  // Sin apps configuradas, nada entra.
  assert.deepEqual(appDelAviso("kenku.myshopify.com", c, firma(c, "secreto-k"), []), { ok: false, motivo: "dominio_desconocido" });
  // Dos apps de tiendas distintas con el mismo dominio: configuración ambigua, no entra con ninguna firma.
  const repetidas = [...apps, { tienda: "OTRA", dominio: "kenku.myshopify.com", clientSecret: "secreto-o" }];
  assert.deepEqual(appDelAviso("kenku.myshopify.com", c, firma(c, "secreto-k"), repetidas), { ok: false, motivo: "dominio_ambiguo" });
  assert.deepEqual(appDelAviso("kenku.myshopify.com", c, firma(c, "secreto-o"), repetidas), { ok: false, motivo: "dominio_ambiguo" });
  // Una app sin secreto no cuenta.
  assert.deepEqual(appDelAviso("vacia.myshopify.com", c, firma(c, ""), [{ tienda: "V", dominio: "vacia.myshopify.com", clientSecret: "" }]), { ok: false, motivo: "dominio_desconocido" });
});

test("dos apps de la misma tienda con el mismo dominio: entra con la firma de cualquiera de las dos", () => {
  // «OFERFY» y «OFERFY PAN» son la misma unidad (OFERFY PAN): por ejemplo, la app vieja y la nueva mientras se cambia.
  const apps = [
    { tienda: "OFERFY", dominio: "oferfy.myshopify.com", clientSecret: "secreto-vieja" },
    { tienda: "OFERFY PAN", dominio: "oferfy.myshopify.com", clientSecret: "secreto-nueva" },
    { tienda: "KENKU", dominio: "kenku.myshopify.com", clientSecret: "secreto-k" },
  ];
  const c = '{"name":"#2001"}';
  const vieja = appDelAviso("oferfy.myshopify.com", c, firma(c, "secreto-vieja"), apps);
  assert.equal(vieja.ok && vieja.app.clientSecret, "secreto-vieja");
  const nueva = appDelAviso("oferfy.myshopify.com", c, firma(c, "secreto-nueva"), apps);
  assert.equal(nueva.ok && nueva.app.clientSecret, "secreto-nueva");
  // La firma de otra tienda sigue sin entrar.
  assert.deepEqual(appDelAviso("oferfy.myshopify.com", c, firma(c, "secreto-k"), apps), { ok: false, motivo: "firma_invalida" });
});

test("salud de la conexión", () => {
  const ahora = Date.parse("2026-11-02T12:00:00Z");
  const h = (n: number) => new Date(ahora - n * 3_600_000).toISOString();
  const base = { activa: true, error: null, ultimaLectura: null, ultimoWebhook: null };
  assert.equal(saludConexion({ ...base, activa: false }, ahora).tono, "aviso");
  assert.equal(saludConexion({ ...base, error: "x" }, ahora).tono, "error");
  assert.equal(saludConexion(base, ahora).tono, "aviso");
  assert.equal(saludConexion({ ...base, ultimaLectura: h(1) }, ahora).tono, "ok");
  assert.equal(saludConexion({ ...base, ultimaLectura: h(5) }, ahora).tono, "aviso");
  assert.equal(saludConexion({ ...base, ultimaLectura: h(20) }, ahora).tono, "error");
  assert.equal(saludConexion({ ...base, ultimaLectura: h(20), ultimoWebhook: h(0.5) }, ahora).tono, "ok");
});

test("días de relleno", () => {
  assert.equal(diasRelleno(7), 7);
  assert.equal(diasRelleno(999), 60);
  assert.equal(diasRelleno(-3), 1);
  assert.equal(diasRelleno("x"), 7);
});
