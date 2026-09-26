import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { homedir } from "node:os";
import { join } from "node:path";
import { ModelRegistry, ModelRuntime } from "@earendil-works/pi-coding-agent";
import { browseWeb } from "../src/browser.ts";
import { DEFAULTS } from "../src/selection.ts";

// Explicit opt-in: only fictional fixture text and the optional public page go to TypeSafe.
if (!process.argv.includes("--live")) throw new Error("Pass --live to use saved Pi TypeSafe credentials and incur API usage.");
const runtime = await ModelRuntime.create({ authPath: join(homedir(), ".pi", "agent", "auth.json"), modelsPath: null, refreshOnCreate: false });
const registry = new ModelRegistry(runtime);
registry.registerProvider("typesafe", { name: "TypeSafe", apiKey: "$TYPESAFE_API_KEY", models: [] });
const key = await registry.getApiKeyForProvider("typesafe");
assert(key, "TypeSafe authentication is required.");
const delayMs = process.argv.includes("--delayed") ? 1_200 : 0;
const catalog = '<h1>Book catalog</h1><form action="/search"><label>Book search <input name="q"></label><button>Search catalog</button></form>';
const server = createServer((request, response) => {
  response.setHeader("Content-Type", "text/html; charset=utf-8");
  if (request.url === "/catalog-ui") { setTimeout(() => response.end(catalog), delayMs); }
  else if (request.url?.startsWith("/search")) {
    const query = new URL(request.url, "http://example.test").searchParams.get("q");
    response.end(query === "moon atlas" ? `<title>Catalog results</title><main>Search results for moon atlas. Page 1: introductory books.
      <button onclick="const main=document.querySelector('main');main.setAttribute('aria-busy','true');setTimeout(()=>{main.innerHTML='<h1>Catalog results: page 2</h1><a href=/details>Moon Atlas: shipping details</a>';main.removeAttribute('aria-busy');},${delayMs})">Next page</button></main>` : "<main>No matching query.</main>");
  } else if (request.url === "/details") response.end("<title>Moon Atlas</title><main><h1>Moon Atlas</h1><table><tr><th>Shipping time</th><td>Ships in 3 business days.</td></tr></table></main>");
  else response.end(delayMs ? `<title>Book catalog</title><main aria-busy="true">Loading catalog</main><script>
    fetch('/catalog-ui').then(r=>r.text()).then(text=>{const main=document.querySelector('main');main.innerHTML=text;main.removeAttribute('aria-busy')});
  </script>` : `<title>Book catalog</title><main>${catalog}</main>`);
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const address = server.address();
assert(address && typeof address !== "string");
try {
  const result = await browseWeb({ url: `http://127.0.0.1:${address.port}/`, goal: "Search the catalog for moon atlas, check further result pages if needed, and find its shipping time.",
    values: { "Book search": "moon atlas" }, expectText: "Ships in 3 business days.", maxSteps: 15, decisionTimeoutMs: 30_000, timeoutMs: 180_000 }, { ...DEFAULTS }, key, undefined, new Map(), process.cwd());
  console.log(JSON.stringify({ case: delayMs ? "live_delayed_workflow" : "live_local_workflow", status: result.status, reason: result.reason, actions: result.trace.map(item => item.action), steps: result.steps,
    snapshots: result.pages.length, jevCalls: result.evaluated, elapsedMs: result.elapsedMs, inputTokens: result.inputTokens, outputTokens: result.outputTokens }, null, 2));
  assert.equal(result.status, "verified");
  assert(result.trace.some(item => item.action === "fill"));
  assert(!result.pages.some(page => page.text.includes("Loading catalog")));
  if (process.argv.includes("--public")) {
    const publicResult = await browseWeb({ url: "https://example.com/", goal: "Read the example domain page and follow its link to find what IANA says about example domains.",
      expectText: "IANA-managed Reserved Domains", maxSteps: 5, maxPages: 3, decisionTimeoutMs: 30_000 }, { ...DEFAULTS }, key, undefined, new Map(), process.cwd());
    console.log(JSON.stringify({ case: "live_public_navigation", status: publicResult.status, reason: publicResult.reason, sources: publicResult.pages.map(page => page.url), steps: publicResult.steps,
      jevCalls: publicResult.evaluated, elapsedMs: publicResult.elapsedMs, inputTokens: publicResult.inputTokens, outputTokens: publicResult.outputTokens }, null, 2));
    assert.equal(publicResult.status, "verified");
  }
} finally { server.closeAllConnections(); server.close(); }
