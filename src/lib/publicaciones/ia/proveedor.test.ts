import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { proveedorTexto } from "./proveedor";

const CLAVES = ["OPENAI_API_KEY", "ANTHROPIC_API_KEY", "AI_PROVEEDOR", "AI_PROVEEDOR_CRM"] as const;
const antes = Object.fromEntries(CLAVES.map((k) => [k, process.env[k]]));
const con = (valores: Partial<Record<(typeof CLAVES)[number], string>>) => {
  for (const k of CLAVES) {
    if (valores[k] === undefined) delete process.env[k];
    else process.env[k] = valores[k];
  }
};

describe("qué IA de texto se usa", () => {
  afterEach(() => con(antes as Partial<Record<(typeof CLAVES)[number], string>>));

  it("con las dos claves, el CRM usa Claude y lo demás sigue con OpenAI", async () => {
    con({ OPENAI_API_KEY: "a", ANTHROPIC_API_KEY: "b" });
    assert.equal(await proveedorTexto("crm"), "anthropic");
    assert.equal(await proveedorTexto(), "openai");
  });

  it("sin la clave de Claude, el CRM sigue con OpenAI", async () => {
    con({ OPENAI_API_KEY: "a" });
    assert.equal(await proveedorTexto("crm"), "openai");
  });

  it("AI_PROVEEDOR_CRM=openai devuelve el CRM a OpenAI; sin ninguna clave, nada", async () => {
    con({ OPENAI_API_KEY: "a", ANTHROPIC_API_KEY: "b", AI_PROVEEDOR_CRM: "openai" });
    assert.equal(await proveedorTexto("crm"), "openai");
    con({});
    assert.equal(await proveedorTexto("crm"), null);
  });

  it("solo con Claude, todo usa Claude", async () => {
    con({ ANTHROPIC_API_KEY: "b" });
    assert.equal(await proveedorTexto(), "anthropic");
    assert.equal(await proveedorTexto("crm"), "anthropic");
  });
});
