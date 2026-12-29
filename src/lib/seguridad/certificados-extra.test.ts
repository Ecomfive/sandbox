import assert from "node:assert/strict";
import { X509Certificate } from "node:crypto";
import tls from "node:tls";
import { test } from "node:test";
import { autoridadesPara, SECTIGO_OV_R36, SECTIGO_RAIZ_R46 } from "./certificados-extra";

test("solo los sitios de la lista reciben certificados extra; los demás usan las raíces de Node", () => {
  assert.equal(autoridadesPara("example.com"), null);
  assert.equal(autoridadesPara("graph.facebook.com"), null);
  for (const sitio of ["www.bcv.org.ve", "WWW.BCV.ORG.VE", "bcv.org.ve"]) {
    const ca = autoridadesPara(sitio);
    assert.ok(ca);
    assert.equal(ca.length, tls.rootCertificates.length + 2);
    assert.ok(ca.includes(SECTIGO_OV_R36) && ca.includes(SECTIGO_RAIZ_R46));
  }
});

test("los certificados extra son los de Sectigo, la intermedia está firmada por la raíz y ninguno está vencido", () => {
  const inter = new X509Certificate(SECTIGO_OV_R36);
  const raiz = new X509Certificate(SECTIGO_RAIZ_R46);
  assert.match(inter.subject, /Sectigo Public Server Authentication CA OV R36/);
  assert.match(raiz.subject, /Sectigo Public Server Authentication Root R46/);
  assert.equal(inter.verify(raiz.publicKey), true);
  assert.equal(raiz.verify(raiz.publicKey), true);
  const ahora = Date.now();
  for (const c of [inter, raiz]) assert.ok(new Date(c.validTo).getTime() > ahora + 90 * 86_400_000, `${c.subject} vence pronto`);
});
