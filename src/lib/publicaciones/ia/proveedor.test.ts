import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { pedirIA, pedirIAEn, proveedorTexto } from "./proveedor";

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

describe("si Claude no atiende, contesta OpenAI", () => {
  const fetchReal = globalThis.fetch;
  let pedidos: string[] = [];
  /** Lo que contesta Claude; OpenAI contesta siempre bien, salvo que se diga otra cosa. */
  const red = (claude: () => Response | Promise<Response>, openai: () => Response = () => Response.json({ output: [{ type: "message", content: [{ type: "output_text", text: "de OpenAI" }] }] })) => {
    pedidos = [];
    globalThis.fetch = (async (url: unknown) => {
      const esClaude = String(url).includes("anthropic.com");
      pedidos.push(esClaude ? "claude" : "openai");
      return esClaude ? claude() : openai();
    }) as typeof fetch;
  };
  const error = (codigo: number, message: string) => () => Response.json({ type: "error", error: { type: "e", message } }, { status: codigo });
  const sinSaldo = error(400, "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.");
  const entrada = { instrucciones: "i", texto: "t", imagenes: [] };
  const crm = () => pedirIA(entrada, false, undefined, "crm");
  const texto = (r: Awaited<ReturnType<typeof pedirIA>>) => ("error" in r ? `error: ${r.error}` : r.texto);

  afterEach(() => {
    globalThis.fetch = fetchReal;
    con(antes as Partial<Record<(typeof CLAVES)[number], string>>);
  });

  it("sin saldo, clave rechazada, al límite, caído o sin conexión: contesta OpenAI y queda dicho qué modelo fue", async () => {
    con({ OPENAI_API_KEY: "a", ANTHROPIC_API_KEY: "b" });
    for (const claude of [sinSaldo, error(401, "invalid x-api-key"), error(429, "rate limit"), error(529, "overloaded"), () => Promise.reject(new TypeError("fetch failed"))]) {
      red(claude);
      const r = await crm();
      assert.equal(texto(r), "de OpenAI");
      assert.deepEqual(pedidos, ["claude", "openai"]);
      assert.match("error" in r ? "" : (r.modelo ?? ""), /^gpt/);
    }
  });

  it("con Claude bien, OpenAI ni se toca", async () => {
    con({ OPENAI_API_KEY: "a", ANTHROPIC_API_KEY: "b" });
    red(() => Response.json({ content: [{ type: "text", text: "de Claude" }] }));
    assert.equal(texto(await crm()), "de Claude");
    assert.deepEqual(pedidos, ["claude"]);
  });

  it("un pedido mal armado o que tardó demasiado no pasa a OpenAI", async () => {
    con({ OPENAI_API_KEY: "a", ANTHROPIC_API_KEY: "b" });
    for (const claude of [error(400, "The request body is not valid JSON"), () => Promise.reject(Object.assign(new Error("t"), { name: "TimeoutError" }))]) {
      red(claude);
      assert.match(texto(await crm()), /^error: /);
      assert.deepEqual(pedidos, ["claude"]);
    }
  });

  it("sin la clave de OpenAI se ve el motivo de Claude; si las dos fallan, el de OpenAI", async () => {
    con({ ANTHROPIC_API_KEY: "b" });
    red(sinSaldo);
    assert.match(texto(await crm()), /Claude no tiene saldo/);
    con({ OPENAI_API_KEY: "a", ANTHROPIC_API_KEY: "b" });
    red(sinSaldo, () => Response.json({ error: { message: "x" } }, { status: 500 }));
    assert.match(texto(await crm()), /OpenAI no respondió/);
  });

  it("quien compara las dos IA (direcciones, Anuncios Meta) no recibe dos veces a OpenAI", async () => {
    con({ OPENAI_API_KEY: "a", ANTHROPIC_API_KEY: "b" });
    red(sinSaldo);
    assert.match(texto(await pedirIAEn("anthropic", entrada)), /saldo/);
    assert.deepEqual(pedidos, ["claude"]);
  });
});
