import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import type { BrowserContext, ElementHandle, Frame, Page, Request } from "playwright";

const CONTROL_SELECTOR = "a[href],button,input,textarea,select,summary,[role=button],[role=link],[role=tab],[role=checkbox],[role=radio],[contenteditable=true]";
const TARGET_LIMIT = 160;
const TEXT_LIMIT = 100_000;
export const ACTION_TIMEOUT_MS = 10_000;
const READY_TIMEOUT_MS = 15_000;
const STABLE_MS = 750;
const POLL_MS = 100;
const LOADING_SELECTOR = '[aria-busy="true"],[data-loading="true"],[data-state="loading"],[role="progressbar"]:not([aria-valuenow]),.loading,.loading-spinner,.spinner,.skeleton,[class*="skeleton-"],[class*="Skeleton"]';
const CONTENT_REQUESTS = new Set(["document", "script", "stylesheet", "fetch", "xhr"]);
interface PageActivity { pending: Set<Request>; version: number }
export interface BrowserActivity { pages: WeakMap<Page, PageActivity>; unassigned: PageActivity }
export interface Readiness {
  ready: boolean;
  waitedMs: number;
  pendingRequests: number;
  loadingIndicators: number;
  missingSelectors: string[];
  documentsLoaded: boolean;
  stable: boolean;
}
export interface ReadinessOptions { readyTimeoutMs?: number; readySelectors?: string[]; loadingSelectors?: string[] }

/** Track content requests across navigation, SPA actions and retained sessions. */
export function trackBrowserActivity(context: BrowserContext): BrowserActivity {
  const pages = new WeakMap<Page, PageActivity>();
  const unassigned: PageActivity = { pending: new Set(), version: 0 };
  const owners = new Map<Request, PageActivity>();
  context.on("request", request => {
    if (!CONTENT_REQUESTS.has(request.resourceType())) return;
    let activity = unassigned;
    try {
      const page = request.frame().page();
      let found = pages.get(page);
      if (!found) { found = { pending: new Set(), version: 0 }; pages.set(page, found); }
      activity = found;
    } catch { /* Navigation can precede frame creation; keep tracking it until completion. */ }
    activity.pending.add(request);
    activity.version++;
    owners.set(request, activity);
  });
  const completed = (request: Request) => {
    const activity = owners.get(request);
    if (activity) { activity.pending.delete(request); activity.version++; owners.delete(request); }
  };
  context.on("requestfinished", completed);
  context.on("requestfailed", completed);
  context.on("response", response => {
    // Event streams never finish; DOM stability and loading markers still apply to their updates.
    if (response.headers()["content-type"]?.includes("text/event-stream")) completed(response.request());
  });
  return { pages, unassigned };
}

export interface Control {
  kind: "click" | "fill" | "select" | "check";
  label: string;
  value: string;
  href: string;
  checked: boolean;
  options: { value: string; label: string; selected: boolean }[];
  formMethod: string;
  formAction: string;
  context: string;
}
export interface Target {
  control: Control;
  handle: ElementHandle<HTMLElement | SVGElement>;
  frame: Frame;
  frameUrl: string;
}
export interface PageEvidence {
  url: string;
  title: string;
  text: string;
  truncated: boolean;
  links: { url: string; label: string }[];
  tables: string[][][];
  frames: { url: string; text: string }[];
}
export interface Snapshot {
  evidence: PageEvidence;
  targets: Target[];
  scrolls: { handle?: ElementHandle<HTMLElement | SVGElement>; frame: Frame; direction: "up" | "down"; label: string }[];
  fingerprint: string;
  challenge: boolean;
  sensitiveFields: boolean;
  truncatedTargets: boolean;
  loadingIndicators: number;
  documentsLoaded: boolean;
  dispose(): Promise<void>;
}

// This function runs in the page. Keep its dependencies inside the function.
function describe(element: Element): Control | null {
  if (!(element instanceof HTMLElement) || !element.isConnected || !element.getClientRects().length ||
      getComputedStyle(element).visibility === "hidden" || element.matches(":disabled,[aria-disabled=true]")) return null;
  const input = element instanceof HTMLInputElement;
  if (input && ["password", "file", "hidden"].includes(element.type)) return null;
  const labels = "labels" in element ? Array.from((element as HTMLInputElement).labels ?? []).map(label => {
    const copy = label.cloneNode(true) as HTMLElement;
    copy.querySelectorAll("input,select,textarea,button").forEach(control => control.remove());
    return copy.textContent ?? "";
  }).join(" ") : "";
  const labelled = (element.getAttribute("aria-labelledby") ?? "").split(/\s+/).map(id => document.getElementById(id)?.textContent ?? "").join(" ");
  const clean = (value: string, length = 200) => value.replace(/\s+/g, " ").trim().slice(0, length);
  const label = clean(element.getAttribute("aria-label") || labelled.trim() || labels || element.innerText || element.getAttribute("placeholder") || element.getAttribute("title") || element.getAttribute("name") || element.tagName);
  const role = element.getAttribute("role");
  if ((input && element.type === "radio" && element.checked) || (role === "radio" && element.getAttribute("aria-checked") === "true")) return null;
  let kind: Control["kind"] = "click";
  if (element instanceof HTMLSelectElement) kind = "select";
  else if ((input && ["checkbox", "radio"].includes(element.type)) || ["checkbox", "radio"].includes(role ?? "")) kind = "check";
  else if ((input && !["submit", "button", "reset", "image", "range", "color"].includes(element.type)) || element instanceof HTMLTextAreaElement || element.isContentEditable) kind = "fill";
  if (kind === "fill" && element.matches("[readonly],[aria-readonly=true]")) return null;
  const form = "form" in element ? (element as HTMLInputElement).form : element.closest("form");
  const submit = element.matches("button:not([type]),button[type=submit],input[type=submit],input[type=image]");
  return {
    kind, label, href: element instanceof HTMLAnchorElement ? element.href : "",
    value: kind === "fill" || kind === "select" ? ("value" in element ? String(element.value) : element.innerText).slice(0, 2_000) : "",
    checked: input ? element.checked : element.getAttribute("aria-checked") === "true",
    options: element instanceof HTMLSelectElement ? Array.from(element.options).filter(option => !option.disabled).slice(0, 80).map(option => ({ value: option.value, label: clean(option.label), selected: option.selected })) : [],
    formMethod: submit && form ? (element.getAttribute("formmethod") || form.method || "get").toUpperCase() : "",
    formAction: submit && form ? new URL(element.getAttribute("formaction") || form.action || location.href, location.href).href : "",
    context: clean(element.parentElement?.innerText ?? "", 300),
  };
}

export const fingerprint = (value: unknown): string => createHash("sha256").update(JSON.stringify(value)).digest("hex");

/** Return a stable observation, or an explicit incomplete observation when the deadline expires. */
export async function settlePage(page: Page, activity: BrowserActivity, options: ReadinessOptions = {}, signal?: AbortSignal): Promise<{ snapshot?: Snapshot; readiness: Readiness }> {
  const started = performance.now();
  const timeout = options.readyTimeoutMs ?? READY_TIMEOUT_MS;
  let stableSince = started;
  let previous = "";
  let snapshot: Snapshot | undefined;
  let readiness: Readiness = { ready: false, waitedMs: 0, pendingRequests: 0, loadingIndicators: 0, missingSelectors: [], documentsLoaded: false, stable: false };
  try {
    while (true) {
      signal?.throwIfAborted();
      if (page.isClosed()) throw new Error("Browser page closed");
      await snapshot?.dispose();
      snapshot = undefined;
      try { snapshot = await observePage(page, options.loadingSelectors); }
      catch { /* A navigation or component replacement invalidates the read; retry only observation. */ }
      const missingSelectors: string[] = [];
      for (const selector of options.readySelectors ?? []) {
        if (!await page.locator(selector).first().isVisible().catch(() => false)) missingSelectors.push(selector);
      }
      const pending = activity.pages.get(page);
      const pendingRequests = (pending?.pending.size ?? 0) + activity.unassigned.pending.size;
      const signature = snapshot ? fingerprint([snapshot.fingerprint, snapshot.loadingIndicators, snapshot.documentsLoaded, pending?.version ?? 0, activity.unassigned.version, missingSelectors]) : "";
      const now = performance.now();
      if (!signature || signature !== previous || pendingRequests || snapshot?.loadingIndicators || !snapshot?.documentsLoaded || missingSelectors.length) stableSince = now;
      previous = signature;
      readiness = { ready: false, waitedMs: Math.round(now - started), pendingRequests,
        loadingIndicators: snapshot?.loadingIndicators ?? 0, missingSelectors, documentsLoaded: snapshot?.documentsLoaded ?? false, stable: !!snapshot && now - stableSince >= STABLE_MS };
      readiness.ready = readiness.stable && !readiness.pendingRequests && !readiness.loadingIndicators && readiness.documentsLoaded && !missingSelectors.length;
      if (readiness.ready || now - started >= timeout) return { snapshot, readiness };
      await delay(Math.min(POLL_MS, Math.max(1, timeout - (now - started))), undefined, { signal });
    }
  } catch (error) { await snapshot?.dispose(); throw error; }
}

export async function observePage(page: Page, loadingSelectors: string[] = []): Promise<Snapshot> {
  const evidence: PageEvidence = { url: page.url(), title: (await page.title()).slice(0, 300), text: "", truncated: false, links: [], tables: [], frames: [] };
  const targets: Target[] = [];
  const scrolls: Snapshot["scrolls"] = [];
  const retained: ElementHandle[] = [];
  let sensitiveFields = false;
  let truncatedTargets = false;
  let challenge = false;
  let loadingIndicators = 0;
  let documentsLoaded = true;
  const scrollPositions: unknown[] = [];
  try {
    for (const frame of page.frames().slice(0, 16)) {
      if (frame.isDetached()) continue;
      if (frame !== page.mainFrame()) {
        const element = await frame.frameElement();
        const visible = await element.isVisible();
        await element.dispose();
        if (!visible) continue;
      }
      const content = await frame.evaluate(({ limit, loadingSelector, customLoading }) => {
        const roots: (Document | ShadowRoot)[] = [document];
        for (let index = 0; index < roots.length && roots.length < 100; index++) {
          for (const node of roots[index].querySelectorAll("*")) if (node.shadowRoot) roots.push(node.shadowRoot);
        }
        const regions = roots.map(root => root.querySelector("main, article") ?? (root instanceof Document ? root.body : root));
        const text = regions.map(region => region instanceof HTMLElement ? region.innerText : Array.from(region?.childNodes ?? []).map(node => node instanceof HTMLElement ? node.innerText : node.textContent ?? "").join("\n")).join("\n").trim();
        const links = roots.flatMap(root => Array.from(root.querySelectorAll<HTMLAnchorElement>("a[href]")))
          .filter(anchor => !!anchor.getClientRects().length).slice(0, 1_000)
          .map(anchor => ({ url: anchor.href.slice(0, 2_000), label: (anchor.innerText || anchor.getAttribute("aria-label") || anchor.href).replace(/\s+/g, " ").slice(0, 200) }));
        const tables = roots.flatMap(root => Array.from(root.querySelectorAll("table"))).filter(table => !!table.getClientRects().length).slice(0, 20).map(table => Array.from(table.rows).slice(0, 200).map(row => Array.from(row.cells).slice(0, 30).map(cell => cell.innerText.slice(0, 500))));
        const visible = (element: Element) => !!element.getClientRects().length && getComputedStyle(element).visibility !== "hidden";
        const loading = roots.flatMap(root => Array.from(root.querySelectorAll([loadingSelector, ...customLoading].join(",")))).filter(visible).length;
        const placeholder = regions.some(region => /^(loading|please wait|加载中|正在加载)[.\s…]*$/i.test(region?.textContent?.trim() ?? ""));
        const sensitive = roots.some(root => Array.from(root.querySelectorAll("input[type=password],input[type=file]")).some(visible));
        const gate = /^(just a moment|attention required|verify you are human)/i.test(document.title) ||
          (/verify (that )?you are human|complete the captcha|人机验证|请完成验证/i.test(document.body?.innerText ?? "") &&
            Array.from(document.querySelectorAll("iframe,button,input")).some(visible));
        return { loadingIndicators: loading + Number(placeholder), documentsLoaded: document.readyState === "complete" && !!document.body, text: text.slice(0, limit), truncated: text.length > limit, links, tables, sensitive, gate, scroll: { y: scrollY, height: innerHeight, total: document.scrollingElement?.scrollHeight ?? 0 } };
      }, { limit: TEXT_LIMIT, loadingSelector: LOADING_SELECTOR, customLoading: loadingSelectors });
      if (frame === page.mainFrame()) evidence.text = content.text;
      else { evidence.frames.push({ url: frame.url(), text: content.text }); evidence.text += `\n[Frame: ${frame.url()}]\n${content.text}`; }
      evidence.truncated ||= content.truncated;
      evidence.links.push(...content.links);
      evidence.tables.push(...content.tables);
      loadingIndicators += content.loadingIndicators;
      documentsLoaded &&= content.documentsLoaded;
      sensitiveFields ||= content.sensitive;
      challenge ||= content.gate;
      scrollPositions.push([frame.url(), content.scroll]);
      if (content.scroll.y > 0) scrolls.push({ frame, direction: "up", label: `Scroll up: ${frame.url()}` });
      if (content.scroll.y + content.scroll.height < content.scroll.total - 5) scrolls.push({ frame, direction: "down", label: `Scroll down: ${frame.url()}` });
      const controls = frame.locator(CONTROL_SELECTOR).filter({ visible: true });
      const count = await controls.count();
      const available = Math.max(0, TARGET_LIMIT - targets.length);
      truncatedTargets ||= count > available;
      const eligible = await Promise.all(Array.from({ length: Math.min(count, available) }, (_, index) => controls.nth(index).elementHandle({ timeout: 1_000 })));
      const handles = eligible.filter((handle): handle is ElementHandle<HTMLElement | SVGElement> => !!handle);
      retained.push(...handles);
      const descriptions = await Promise.all(handles.map(handle => handle.evaluate(describe)));
      descriptions.forEach((control, index) => { if (control) targets.push({ control, handle: handles[index], frame, frameUrl: frame.url() }); });
      const containers = frame.locator("main,section,div,[role=region],[role=list]");
      const indices = await containers.evaluateAll(elements => elements.flatMap((element, index) =>
        element.clientHeight > 30 && element.scrollHeight > element.clientHeight + 5 && /auto|scroll/.test(getComputedStyle(element).overflowY) ? [index] : []).slice(0, 12));
      for (const index of indices) {
        const handle = await containers.nth(index).elementHandle({ timeout: 1_000 });
        if (!handle) continue;
        retained.push(handle);
        const info = await handle.evaluate(element => ({ y: element.scrollTop, height: element.clientHeight, total: element.scrollHeight,
          label: element.getAttribute("aria-label") || element.id || element.tagName }));
        scrollPositions.push([frame.url(), info]);
        if (info.y > 0) scrolls.push({ handle, frame, direction: "up", label: `Scroll up in ${info.label}` });
        if (info.y + info.height < info.total - 5) scrolls.push({ handle, frame, direction: "down", label: `Scroll down in ${info.label}` });
      }
    }
    evidence.truncated ||= evidence.text.length > TEXT_LIMIT;
    evidence.text = evidence.text.slice(0, TEXT_LIMIT);
    let tableChars = 0;
    evidence.tables = evidence.tables.slice(0, 20).map(table => table.slice(0, 100).map(row => row.slice(0, 20).map(cell => { const text = cell.slice(0, Math.max(0, Math.min(200, 100_000 - tableChars))); tableChars += text.length; return text; })));
    evidence.frames = evidence.frames.map(frame => ({ ...frame, text: frame.text.slice(0, 6_000) }));
    evidence.links = Array.from(new Map(evidence.links.map(link => [link.url, link])).values()).slice(0, 1_000);
    return { evidence, targets, scrolls, sensitiveFields, challenge, truncatedTargets, loadingIndicators, documentsLoaded,
      fingerprint: fingerprint([evidence.url, evidence.title, evidence.text, evidence.links, evidence.tables, targets.map(target => target.control), scrollPositions]),
      dispose: async () => { await Promise.all(retained.map(handle => handle.dispose().catch(() => {}))); } };
  } catch (error) {
    await Promise.all(retained.map(handle => handle.dispose().catch(() => {})));
    throw error;
  }
}

export async function targetIsFresh(target: Target): Promise<boolean> {
  if (target.frame.isDetached() || target.frame.url() !== target.frameUrl) return false;
  return target.handle.evaluate(describe).then(current => JSON.stringify(current) === JSON.stringify(target.control), () => false);
}

export async function executeTarget(target: Target, value?: string): Promise<void> {
  switch (target.control.kind) {
    case "fill": await target.handle.fill(value!, { timeout: ACTION_TIMEOUT_MS }); break;
    case "select": await target.handle.selectOption(value!, { timeout: ACTION_TIMEOUT_MS }); break;
    case "check": await target.handle.setChecked(!target.control.checked, { timeout: ACTION_TIMEOUT_MS }); break;
    case "click": await target.handle.click({ timeout: ACTION_TIMEOUT_MS }); break;
  }
}

export async function executeScroll(scroll: Snapshot["scrolls"][number]): Promise<void> {
  const sign = scroll.direction === "down" ? 1 : -1;
  if (scroll.handle) await scroll.handle.evaluate((element, direction) => element.scrollBy(0, direction * Math.max(100, element.clientHeight * 0.8)), sign);
  else await scroll.frame.evaluate(direction => window.scrollBy(0, direction * innerHeight * 0.8), sign);
}
