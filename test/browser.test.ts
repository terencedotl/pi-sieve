import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import { test } from "node:test";
import { browseWeb, safeWebUrl } from "../src/browser.ts";
import { DEFAULTS } from "../src/selection.ts";

async function startPage(html: () => string): Promise<{ server: Server; url: string }> {
  const server = createServer((_request, response) => {
    response.setHeader("Content-Type", "text/html; charset=utf-8");
    response.end(html());
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing test port");
  return { server, url: `http://127.0.0.1:${address.port}/` };
}

test("browser reads two origins and Jev selects only an observed link", async t => {
  const destination = await startPage(() => "<title>Answer</title><main>The answer is 42.</main>");
  const start = await startPage(() => `<title>Index</title><main>Start here. <a href="${destination.url}">Read the answer</a></main>`);
  t.after(() => { start.server.close(); destination.server.close(); });
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (_url: unknown, init: RequestInit) => {
    await new Promise(resolve => setTimeout(resolve, 10));
    calls++;
    const body = JSON.parse(String(init.body));
    assert.equal(body.state.current.url, start.url);
    assert.equal(body.questions.next.criteria.link_0.url, destination.url);
    return Response.json({ model: DEFAULTS.model, answers: { next: {
      type: "choice", choice: "link_0", confidence: 1,
      probabilities: { DONE: 0, STOP: 0, link_0: 1 },
    } }, usage: { input_tokens: 20, output_tokens: 3 } });
  });
  const result = await browseWeb({ url: start.url, goal: "Find the answer", maxPages: 2 }, { ...DEFAULTS, timeoutMs: 1 }, "test-key");
  assert.equal(result.status, "page_limit");
  assert.deepEqual(result.pages.map(page => page.url), [start.url, destination.url]);
  assert.match(result.pages[1].text, /answer is 42/);
  assert.equal(result.inputTokens, 20);
  assert.equal(calls, 1);
});

test("invalid and private destinations are rejected before browser launch", async () => {
  assert.equal(safeWebUrl("file:///etc/passwd"), undefined);
  assert.equal(safeWebUrl("http://127.0.0.1:8000"), undefined);
  assert.equal(safeWebUrl("https://192.168.1.1"), undefined);
  assert.equal(safeWebUrl("https://user:pass@example.com"), undefined);
  assert.equal((await browseWeb({ url: "not a URL", goal: "Read", maxPages: 1 }, { ...DEFAULTS }, "test-key")).reason, "invalid_url");
  assert.equal((await browseWeb({ url: "https://example.com", goal: "Read", maxPages: 1 }, { ...DEFAULTS })).reason, "missing_key");
});
