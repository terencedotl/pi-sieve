import assert from "node:assert/strict";
import { createServer, type RequestListener } from "node:http";
import { once } from "node:events";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { browseWeb, closeBrowsers, safeWebUrl, type BrowserSessions } from "../src/browser.ts";
import { DEFAULTS } from "../src/selection.ts";

async function startPage(t: TestContext, handler: RequestListener): Promise<string> {
  const server = createServer((request, response) => { response.setHeader("Content-Type", "text/html; charset=utf-8"); handler(request, response); });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing test port");
  return `http://127.0.0.1:${address.port}`;
}
interface Candidate { action?: string; label?: string; url?: string; filled?: boolean; checked?: boolean }
interface DecisionBody { state: { current?: { url: string; text: string }; field?: string }; questions: { next: { criteria: Record<string, Candidate | string> } } }
function chooser(t: TestContext, pick: (body: DecisionBody) => string): () => number {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (_url: unknown, init: RequestInit) => {
    const body: DecisionBody = JSON.parse(String(init.body));
    const selected = pick(body);
    assert(Object.hasOwn(body.questions.next.criteria, selected), `Unobserved selection: ${selected}`);
    calls++;
    await new Promise(resolve => setTimeout(resolve, 10));
    return Response.json({ model: DEFAULTS.model, answers: { next: { type: "choice", choice: selected, confidence: 1,
      probabilities: Object.fromEntries(Object.keys(body.questions.next.criteria).map(key => [key, Number(key === selected)])) } }, usage: { input_tokens: 20, output_tokens: 3 } });
  });
  return () => calls;
}
function find(body: DecisionBody, action: string, label?: string): string {
  const found = Object.entries(body.questions.next.criteria).find(([, candidate]) => typeof candidate !== "string" && candidate.action === action && (label === undefined || candidate.label === label));
  assert(found, `Missing ${action}: ${label}; ${JSON.stringify(body.questions.next.criteria)}`);
  return found[0];
}

test("cross-origin navigation preserves sources and verifies an exact observation", async t => {
  const destination = await startPage(t, (_request, response) => response.end("<title>Answer</title><main>The answer is 42.</main>"));
  const start = await startPage(t, (_request, response) => response.end(`<title>Index</title><main>Start here. <a href="${destination}/">Read the answer</a></main>`));
  const calls = chooser(t, body => find(body, "click", "Read the answer"));
  const result = await browseWeb({ url: `${start}/`, goal: "Find the answer", maxPages: 2, expectText: "answer is 42" }, { ...DEFAULTS, timeoutMs: 1 }, "test-key");
  assert.equal(result.status, "verified");
  assert.deepEqual(result.pages.map(page => page.url), [`${start}/`, `${destination}/`]);
  assert.equal(result.inputTokens, 20);
  assert.equal(calls(), 1);
});

test("search, select, checkbox, dynamic pagination, nested scroll, frame and popup form one browser run", async t => {
  const destination = await startPage(t, (_request, response) => response.end("<title>Receipt</title><main>Workflow receipt: 42</main>"));
  const origin = await startPage(t, (request, response) => {
    if (request.url?.startsWith("/search")) {
      assert.equal(new URL(request.url, "http://example.test").searchParams.get("q"), "test query");
      response.end(`<main><label>Category <select id="category"><option>All</option><option value="books">Books</option></select></label>
        <label><input id="available" type="checkbox">Available only</label><button onclick="if(category.value==='books'&&available.checked){document.querySelector('#results').hidden=false}">Apply filters</button>
        <section id="results" hidden><table><tr><th>Item</th><th>Price</th></tr><tr><td>Book one</td><td>12</td></tr></table>
        <button id="next" onclick="this.previousElementSibling.rows[1].cells[0].innerText='Book two';this.remove()">Next page</button>
        <div id="feed" aria-label="Results feed" style="height:100px;overflow:auto" onscroll="document.querySelector('#frame').hidden=false"><div style="height:1000px">More results below</div></div>
        <iframe id="frame" hidden src="/frame"></iframe></section></main>`);
    } else if (request.url === "/frame") response.end(`<main>Details frame <a target="_blank" href="${destination}/">Open receipt</a></main>`);
    else response.end('<main><form action="/search"><label>Search <input name="q"></label><button>Search now</button></form></main>');
  });
  const actions = [["fill", "Search"], ["click", "Search now"], ["select", "Category"], ["check", "Available only"], ["click", "Apply filters"], ["click", "Next page"], ["scroll", "Scroll down in Results feed"], ["click", "Open receipt"]];
  let index = 0;
  chooser(t, body => {
    if (body.state.field) return body.state.field === "Category" ? "value_1" : "value_0";
    const [action, label] = actions[index++];
    return find(body, action, label);
  });
  const directory = await mkdtemp(join(tmpdir(), "sieve-browser-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const result = await browseWeb({ url: `${origin}/`, goal: "Search test query, filter Books and Available only, read the next page and scroll to the receipt", values: { Search: "test query" }, expectText: "Workflow receipt: 42" }, { ...DEFAULTS }, "test-key", undefined, new Map(), directory);
  assert.equal(result.status, "verified", JSON.stringify(result));
  assert.equal(result.steps, actions.length);
  assert(result.pages.some(page => page.text.includes("Book one")));
  assert(result.pages.some(page => page.text.includes("Book two")));
  assert(result.pages.some(page => page.tables.length));
  assert(result.pages.some(page => page.frames.length));
  assert(result.duplicates >= 2);
  assert.equal(result.pages.at(-1)?.url, `${destination}/`);
  assert(result.outputPath);
  const saved = JSON.parse(await readFile(result.outputPath, "utf8"));
  assert.equal(saved.steps, actions.length);
  assert.equal((await stat(result.outputPath)).mode & 0o777, 0o600);
  assert(!JSON.stringify(result.trace).includes("test query"));
});

test("writes require exact origin authorization; retained sessions resume and close", async t => {
  let writes = 0;
  const origin = await startPage(t, (request, response) => {
    if (request.method === "POST") { writes++; response.setHeader("Set-Cookie", "saved=yes; Path=/"); response.end("<main>Saved successfully</main>"); }
    else if (request.url === "/account") response.end(`<main>${request.headers.cookie === "saved=yes" ? "Logged in" : "Anonymous"}</main>`);
    else response.end('<main><form action="/save" method="POST" onsubmit="return confirm(\'Save the record?\')"><button>Save record</button></form></main>');
  });
  chooser(t, body => find(body, "click", "Save record"));
  const sessions: BrowserSessions = new Map();
  t.after(() => closeBrowsers(sessions));
  const blocked = await browseWeb({ url: `${origin}/`, goal: "Save record", keepOpen: true }, { ...DEFAULTS }, "test-key", undefined, sessions);
  assert.equal(blocked.reason, "write_blocked");
  assert.equal(writes, 0);
  assert(blocked.session);
  const saved = await browseWeb({ session: blocked.session, goal: "Save record", writeOrigins: [origin], keepOpen: true, expectText: "Saved successfully" }, { ...DEFAULTS }, "test-key", undefined, sessions);
  assert.equal(saved.status, "verified");
  assert.equal(writes, 1);
  const resumed = await browseWeb({ session: saved.session, url: `${origin}/account`, goal: "Read account", expectText: "Logged in", keepOpen: true }, { ...DEFAULTS }, "test-key", undefined, sessions);
  assert.equal(resumed.status, "verified");
  assert.equal(await closeBrowsers(sessions, resumed.session), 1);
  assert.equal(sessions.size, 0);
});

test("missing values and invalid choices stop without a fabricated action", async t => {
  const origin = await startPage(t, (_request, response) => response.end('<main><label>Search <input></label></main>'));
  chooser(t, body => find(body, "fill", "Search"));
  const missing = await browseWeb({ url: `${origin}/`, goal: "Search for a book" }, { ...DEFAULTS }, "test-key");
  assert.equal(missing.status, "needs_input");
  assert.equal(missing.pending?.field, "Search");
  assert.equal(missing.steps, 0);
  t.mock.method(globalThis, "fetch", async () => Response.json({ answers: { next: { type: "choice", choice: "invented", confidence: 1, probabilities: { invented: 1 } } } }));
  const invalid = await browseWeb({ url: `${origin}/`, goal: "Read" }, { ...DEFAULTS }, "test-key");
  assert.equal(invalid.reason, "invalid_response");
  assert.equal(invalid.steps, 0);
});

test("stale controls are re-observed without clicking their replacements", async t => {
  const origin = await startPage(t, (_request, response) => response.end('<main><button onclick="document.body.innerText=\'Wrong click\'">Old action</button></main>'));
  const sessions: BrowserSessions = new Map();
  let changed = false;
  chooser(t, body => {
    if (changed) return "STOP";
    changed = true;
    return find(body, "click", "Old action");
  });
  const original = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (...args: Parameters<typeof fetch>) => {
    const response = await original(...args);
    if ([...sessions.values()][0]) await [...sessions.values()][0].page.evaluate(() => { document.querySelector("button")!.outerHTML = "<button>New action</button>"; });
    return response;
  });
  const result = await browseWeb({ url: `${origin}/`, goal: "Read action" }, { ...DEFAULTS }, "test-key", undefined, sessions);
  assert.equal(result.steps, 0);
  assert.equal(result.trace[0].outcome, "stale");
  assert(!result.pages.some(page => page.text.includes("Wrong click")));
});

test("cancellation closes retained browsers and suppresses obsolete evidence", async t => {
  const origin = await startPage(t, (_request, response) => response.end("<main>Waiting</main>"));
  const abort = new AbortController();
  chooser(t, () => { abort.abort(); return "WAIT"; });
  const sessions: BrowserSessions = new Map();
  const result = await browseWeb({ url: `${origin}/`, goal: "Wait for content", keepOpen: true }, { ...DEFAULTS }, "test-key", abort.signal, sessions);
  assert.equal(result.reason, "cancelled");
  assert.deepEqual(result.pages, []);
  assert.equal(sessions.size, 0);
});

test("URL validation rejects private and non-web destinations, preserving SPA hashes", async () => {
  for (const url of ["file:///etc/passwd", "http://127.0.0.1:8000", "https://192.168.1.1", "https://user:pass@example.com"]) assert.equal(safeWebUrl(url), undefined);
  assert.equal(safeWebUrl("https://example.com/#details"), "https://example.com/#details");
  assert.equal((await browseWeb({ url: "not a URL", goal: "Read" }, { ...DEFAULTS }, "test-key")).reason, "invalid_url");
  assert.equal((await browseWeb({ url: "https://example.com", goal: "Read" }, { ...DEFAULTS })).reason, "missing_key");
});

test("shadow controls and SPA hash routes are observed after real clicks", async t => {
  const origin = await startPage(t, (_request, response) => response.end(`<main><div id="host"></div></main><script>
    host.attachShadow({mode:'open'}).innerHTML='<button>Open details</button>';
    host.shadowRoot.querySelector('button').onclick=()=>{location.hash='details';host.shadowRoot.innerHTML='<p>Shadow detail: 42</p>'};
  </script>`));
  chooser(t, body => find(body, "click", "Open details"));
  const result = await browseWeb({ url: `${origin}/`, goal: "Read details", expectText: "Shadow detail: 42" }, { ...DEFAULTS }, "test-key");
  assert.equal(result.status, "verified");
  assert.equal(result.pages.at(-1)?.url, `${origin}/#details`);
});

test("page and depth budgets stop scripted navigation before another page request", async t => {
  let navigations = 0;
  const origin = await startPage(t, (request, response) => {
    if (request.url === "/next") navigations++;
    response.end('<main><button onclick="location.href=\'/next\'">Next</button></main>');
  });
  chooser(t, body => find(body, "click", "Next"));
  for (const [budget, reason] of [[{ maxPages: 1 }, "page_limit"], [{ maxDepth: 0 }, "depth_limit"]] as const) {
    const result = await browseWeb({ url: `${origin}/`, goal: "Read next page", ...budget }, { ...DEFAULTS }, "test-key");
    assert.equal(result.reason, reason);
  }
  assert.equal(navigations, 0);
});

test("JavaScript POST is blocked and no-progress waits stop within the action budget", async t => {
  let writes = 0;
  const origin = await startPage(t, (request, response) => {
    if (request.method === "POST") writes++;
    response.end('<main>Ready <button onclick="fetch(\'/write\',{method:\'POST\'}).catch(()=>{})">Update</button></main>');
  });
  chooser(t, body => find(body, "click", "Update"));
  const blocked = await browseWeb({ url: `${origin}/`, goal: "Update record" }, { ...DEFAULTS }, "test-key");
  assert.equal(blocked.reason, "write_blocked");
  assert.equal(writes, 0);
  chooser(t, () => "WAIT");
  const looping = await browseWeb({ url: `${origin}/`, goal: "Wait for data" }, { ...DEFAULTS }, "test-key");
  assert.equal(looping.reason, "no_progress");
  assert.equal(looping.steps, 3);
  const timed = await browseWeb({ url: `${origin}/`, goal: "Wait for data", timeoutMs: 1_000 }, { ...DEFAULTS }, "test-key");
  assert.equal(timed.reason, "run_timeout");
});


test("concurrent launches cannot exceed the retained session limit", async t => {
  const origin = await startPage(t, (_request, response) => response.end("<main>Session ready</main>"));
  const sessions: BrowserSessions = new Map();
  t.after(() => closeBrowsers(sessions));
  const results = await Promise.all(Array.from({ length: 4 }, () => browseWeb({ url: `${origin}/`, goal: "Read", expectText: "Session ready", keepOpen: true }, { ...DEFAULTS }, "test-key", undefined, sessions)));
  assert.equal(results.filter(result => result.status === "verified").length, 3);
  assert.equal(results.filter(result => result.reason === "session_limit").length, 1);
  assert.equal(sessions.size, 3);
});

test("Jev waits for a delayed component instead of judging its loading placeholder", async t => {
  const origin = await startPage(t, (_request, response) => response.end(`<main aria-busy="true">Loading catalog</main><script>
    setTimeout(() => { document.querySelector('main').innerHTML='<button>Read loaded catalog</button>'; document.querySelector('main').setAttribute('aria-busy','false'); }, 1200);
  </script>`));
  const judged: string[] = [];
  chooser(t, body => { judged.push(body.state.current!.text); return "DONE"; });
  await browseWeb({ url: `${origin}/`, goal: "Read the loaded catalog" }, { ...DEFAULTS }, "test-key");
  assert.equal(judged.length, 1);
  assert.match(judged[0], /Read loaded catalog/, "The first Jev request must contain the loaded component, not its placeholder");
});

test("in-flight component requests block judgment on initial and post-click pages without loading markers", async t => {
  const origin = await startPage(t, (request, response) => {
    if (request.url === "/initial" || request.url === "/updated") {
      setTimeout(() => response.end(request.url === "/initial" ? "Initial component loaded" : "Updated component loaded"), 1200);
    } else response.end(`<main>Empty catalog</main><script>
      fetch('/initial').then(r=>r.text()).then(text=>{document.querySelector('main').innerHTML=text+'<button>Load details</button>'; document.querySelector('button').onclick=()=>fetch('/updated').then(r=>r.text()).then(text=>document.querySelector('main').innerText=text);});
    </script>`);
  });
  const judged: string[] = [];
  chooser(t, body => {
    judged.push(body.state.current!.text);
    return judged.length === 1 ? find(body, "click", "Load details") : "DONE";
  });
  const result = await browseWeb({ url: `${origin}/`, goal: "Load the catalog and details" }, { ...DEFAULTS }, "test-key");
  assert.equal(result.status, "done_unverified");
  assert.equal(judged.length, 2);
  assert.match(judged[0], /Initial component loaded/);
  assert.match(judged[1], /Updated component loaded/);
  assert.equal(result.steps, 1);
});

test("loading or unstable pages time out without Jev judgments or premature exact verification", async t => {
  const origin = await startPage(t, (request, response) => response.end(request.url === "/changing"
    ? '<main>Placeholder</main><script>let n=0;setInterval(()=>document.querySelector("main").innerText="Placeholder "+n++,100)</script>'
    : '<main><div class="skeleton">Placeholder</div></main>'));
  const calls = chooser(t, () => "DONE");
  const sessions: BrowserSessions = new Map();
  t.after(() => closeBrowsers(sessions));
  const loading = await browseWeb({ url: `${origin}/`, goal: "Read", expectText: "Placeholder", readyTimeoutMs: 1000, keepOpen: true }, { ...DEFAULTS }, "test-key", undefined, sessions);
  assert.equal(loading.reason, "page_not_ready");
  assert.equal(loading.status, "needs_attention");
  assert(loading.readiness!.loadingIndicators > 0);
  assert.equal(loading.readiness!.ready, false);
  assert.equal(calls(), 0);
  assert(loading.session);
  await sessions.get(loading.session)!.page.evaluate(() => { document.querySelector('main')!.innerHTML = "Loaded result"; });
  const resumed = await browseWeb({ session: loading.session, goal: "Read", expectText: "Loaded result" }, { ...DEFAULTS }, "test-key", undefined, sessions);
  assert.equal(resumed.status, "verified");
  const changing = await browseWeb({ url: `${origin}/changing`, goal: "Read", readyTimeoutMs: 1000 }, { ...DEFAULTS }, "test-key");
  assert.equal(changing.reason, "page_not_ready");
  assert.equal(changing.readiness!.stable, false);
  assert.equal(calls(), 0);
});

test("DONE is discarded when a component changes while Jev is deciding", async t => {
  const origin = await startPage(t, (_request, response) => response.end("<main>Old catalog state</main>"));
  const sessions: BrowserSessions = new Map();
  const judged: string[] = [];
  chooser(t, body => { judged.push(body.state.current!.text); return "DONE"; });
  const scriptedFetch = globalThis.fetch;
  let changed = false;
  t.mock.method(globalThis, "fetch", async (...args: Parameters<typeof fetch>) => {
    const response = await scriptedFetch(...args);
    if (!changed) {
      changed = true;
      await [...sessions.values()][0].page.evaluate(() => {
        document.querySelector("main")!.setAttribute("aria-busy", "true");
        setTimeout(() => { document.querySelector("main")!.innerHTML = "Updated catalog state"; document.querySelector("main")!.removeAttribute("aria-busy"); }, 1200);
      });
    }
    return response;
  });
  const result = await browseWeb({ url: `${origin}/`, goal: "Read the current catalog" }, { ...DEFAULTS }, "test-key", undefined, sessions);
  assert.equal(result.status, "done_unverified");
  assert.deepEqual(judged, ["Old catalog state", "Updated catalog state"]);
  assert.equal(result.trace[0].action, "reobserve");
  assert.equal(result.steps, 0);
});

test("explicit readiness selectors wait for hydration and report missing components", async t => {
  const origin = await startPage(t, (_request, response) => response.end(`<main><button>Open details</button><span id="ready" hidden>Controls hydrated</span></main><script>
    setTimeout(()=>{document.querySelector('button').onclick=()=>document.querySelector('main').append('Hydrated action succeeded');document.querySelector('#ready').hidden=false;},1200);
  </script>`));
  const judged: string[] = [];
  chooser(t, body => { judged.push(body.state.current!.text); return find(body, "click", "Open details"); });
  const ready = await browseWeb({ url: `${origin}/`, goal: "Open details", readySelectors: ["#ready"], expectText: "Hydrated action succeeded" }, { ...DEFAULTS }, "test-key");
  assert.equal(ready.status, "verified");
  assert.equal(ready.steps, 1);
  assert.match(judged[0], /Controls hydrated/);
  const missing = await browseWeb({ url: `${origin}/`, goal: "Read a missing component", readySelectors: ["#missing-component"], readyTimeoutMs: 1000 }, { ...DEFAULTS }, "test-key");
  assert.equal(missing.reason, "page_not_ready");
  assert.deepEqual(missing.readiness!.missingSelectors, ["#missing-component"]);
  assert.equal(judged.length, 1);
});

test("loading indicators in visible frames and open shadow roots delay the first judgment", async t => {
  const origin = await startPage(t, (request, response) => response.end(request.url === "/frame"
    ? '<main aria-busy="true">Loading frame</main><script>setTimeout(()=>{document.querySelector("main").innerHTML="Frame loaded";document.querySelector("main").removeAttribute("aria-busy")},1200)</script>'
    : `<main><div id="host"></div><iframe src="/frame"></iframe></main><script>
      const root=document.querySelector('#host').attachShadow({mode:'open'});root.innerHTML='<div class="skeleton">Loading shadow</div>';setTimeout(()=>root.innerHTML='<p>Shadow loaded</p>',1200);
    </script>`));
  const judged: string[] = [];
  chooser(t, body => { judged.push(body.state.current!.text); return "DONE"; });
  const result = await browseWeb({ url: `${origin}/`, goal: "Read both components" }, { ...DEFAULTS }, "test-key");
  assert.equal(result.status, "done_unverified");
  assert.equal(judged.length, 1);
  assert.match(judged[0], /Shadow loaded/);
  assert.match(judged[0], /Frame loaded/);
});
