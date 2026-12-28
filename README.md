# Pi Sieve

English | [简体中文](README_zh.md)

Pi Sieve is a Pi extension that delegates on-demand semantic judgments to Jev:
classify operation outcomes, assess evidence for a hypothesis, retrieve project
memories and guides, select a candidate action, or operate and crawl web pages. The main model calls Sieve when
needed and receives typed judgments or relevant reference material. A bounded
evidence diagnosis can read approved followup batches for unresolved items inside
one tool call. Web browsing executes Jev-selected observed controls inside one bounded
call. Sieve does not automatically review every command or execute selected scoring actions itself.

**Source compatibility:** Pi `>=0.86.1 <2.0.0` and Node **22.19+**. The full suite passes on Pi 0.86.1 and 1.12.0. SDK and package loading tests also cover 0.87.1, 0.99.2, 1.0.0, 1.0.4, 1.1.0, 1.6.0, 1.9.1, and 1.11.0.

**Version scope:** The published release is [v1.0.0](https://github.com/terencedotl/pi-sieve/releases/tag/v1.0.0). This checkout contains the unreleased 1.3.1 candidate, including bounded evidence diagnosis and browser tools. Use a local checkout to test those features, or [pin the published tag](#more-installation-options) to use the released feature set.

## Install and log in

Run in your terminal:

```sh
pi install git:github.com/terencedotl/pi-sieve
pi list
pi
```

If Pi is already running, enter `/reload` in that session. Then enter this **inside
Pi**, and paste your own [TypeSafe key](https://console.typesafe.ai) into the login
dialog, not into chat:

```text
/login typesafe
```

Sieve registers TypeSafe for authentication only; your main chat model is unchanged.
Pi saves the key in its user-level `auth.json`. Saving it does not validate the key;
the next enabled Sieve tool call does. See [privacy and credentials](PRIVACY.md#credentials).

To update an unpinned installation, run in your terminal, then `/reload` inside Pi:

```sh
pi update git:github.com/terencedotl/pi-sieve
```

To uninstall, run in your terminal:

```sh
pi remove git:github.com/terencedotl/pi-sieve
```

## Commands

Enter these commands **inside Pi**:

| Command | Effect |
| --- | --- |
| `/sieve on` | Enable Jev for diagnosis, inspection, retrieval, candidate selection, and browsing. |
| `/sieve off` | Stop Jev calls: browsing and scoring return unavailable, diagnosis returns pending evidence, inspection returns raw observations, and retrieval uses local keywords. |
| `/sieve status` | Show enabled state and the latest operation, reason, counts, duration, model, and reported token usage. |
| `/reload` | Reload installed extensions after an installation or update. |
| `/login typesafe` | Configure the TypeSafe API key through Pi. |

These are **model tools**, not terminal commands or slash commands. Ask Pi to call
them using the examples below:

| Tool | Input | Result |
| --- | --- | --- |
| `sieve_inspect` | `source` and `mode` (`outcome` or `evidence`) | Per-observation judgments, or raw observations on fallback. |
| `sieve_diagnose` | `source` | Resolve an evidence batch with up to two approved followup batches; return completed judgments and pending evidence. |
| `sieve_search` | `query` | Relevant memory and guide bodies, with source paths. |
| `sieve_score` | `context`, `question`, `criteria`, `options`; or `context` and `profile` | One selected option, or no selection when unavailable. |
| `sieve_browse` | `goal`, starting `url` or retained `session`; optional input `values`, budgets, origins and evidence assertions | Browser actions, sourced page snapshots, a JSON crawl artifact and optional session ID. |
| `sieve_browser_close` | Optional `session` | Close one retained browser, or all retained browsers. |

Installing or enabling Sieve does not force the main model to call it. Ordinary
conversation and unrelated tools do not trigger Jev requests.

### Operate and crawl web pages

Load this checkout with `pi -e ./src/index.ts`, or install its local path and
`/reload` Pi. Install the pinned Chromium once:

```sh
node node_modules/playwright/cli.js install chromium
```

Ask Pi to use `sieve_browse` with a URL and an authorized goal. One call reads the
page, asks Jev to choose an observed action, executes it, and reads the new state.
Supported actions include links and buttons, text inputs, native selects,
checkboxes and radio buttons, page and container scrolling, navigation, browser
back, tab switching and tab closing. Visible iframes and open shadow roots are
included. New popup tabs become the current page. Each action uses the observed
DOM element and checks it again before execution; detached or changed targets
are observed again. Alerts are acknowledged; confirmation dialogs are accepted
only for explicitly authorized write origins. Text prompts are dismissed and
reported as blocked. An uncertain execution stops without retrying the action.

Jev chooses supplied input values by their labels; it does not generate text.
The main model must supply the approved values needed for searches or forms:

```json
{
  "url": "https://example.com/catalog",
  "goal": "Search for moon atlas, inspect further result pages and find its shipping time.",
  "values": { "Book search": "moon atlas" },
  "maxPages": 10,
  "maxSteps": 40
}
```

This is a parameter example; example.com has no catalog application. A runnable
fictional catalog is included in the opt-in live check below.

The crawler collects visible text, links, tables and visible frame text. It
keeps different content states at the same URL, so JavaScript pagination and
infinite scrolling can produce additional snapshots. Repeated URL/content
snapshots are deduplicated. Each snapshot records its URL, title, capture time,
depth and content hash. `outputPath` points to the full bounded JSON run under
`.pi/sieve/browser-runs/`; files are created with mode `0600`. Inline results
contain the latest ten snapshots with up to 6,000 text characters each and the
latest fifteen actions. The artifact also contains extracted tables and links.

| Parameter | Default and scope |
| --- | --- |
| `maxPages` | 10 unique page URLs; range 1–50. Same-URL content updates also consume action and data budgets. |
| `maxSteps` | 40 executed actions; range 1–100. Repeated unchanged states stop after three repeats. |
| `maxDepth` | 5 navigation levels; range 0–20. Known visited pages may be revisited. |
| `timeoutMs` | 120,000 ms for the entire run; maximum 600,000 ms. |
| `readyTimeoutMs` | 15,000 ms per readiness check; range 1,000–60,000 ms. Expiry returns `page_not_ready`. |
| `readySelectors` | Optional selectors that must all be visible in each current main page, including open shadow roots. Use a known hydration marker such as `[data-ready=true]`, or a ready control such as `button:enabled`. |
| `loadingSelectors` | Additional CSS selectors for site-specific loading placeholders that must disappear. |
| `decisionTimeoutMs` | 10,000 ms per Jev choice; range 1,000–30,000 ms. Independent of the global Sieve scoring deadline. |
| `allowedOrigins` | Cross-site navigation by default; supply exact origins to restrict navigation, including frames. |
| `writeOrigins` | Empty by default. Explicit exact origins allow non-read HTTP requests and WebSockets for authorized work. |
| `expectText`, `expectUrl` | Optional exact assertions against the current observed page; when both are supplied, both must match. |
| `keepOpen`, `session` | Retain and resume the isolated browser, including its in-memory cookies; default closes it after the run. |
| `headless` | `true` on creation; use `false` for a visible browser that permits manual login or verification. |

A `DONE` choice returns `done_unverified`. `verified` means only that the supplied
exact text/URL checks passed; neither status proves a transaction succeeded on
the server. Cite the observed sources and inspect the evidence. `needs_input`
returns the field needing a value. `needs_attention` identifies manual login,
verification, blocked writes, assertion failure or uncertain execution. Completed
snapshots survive service failures. Cancellation closes the active browser and
suppresses obsolete output.

For login, start a visible browser with `headless:false`, `keepOpen:true` and
explicit `writeOrigins` for the authorized login site. Complete login manually
in that window, then call `sieve_browse` with the returned `session` ID, a goal,
and any needed write authorization. Password and file inputs are excluded from
automatic actions. Do not pass credentials in `values`. For authenticated pages,
ensure their contents may be uploaded to TypeSafe. Sieve does not import your
normal browser profile. Cookies are held only in the retained browser, with at
most three sessions and ten tabs each. Use `sieve_browser_close` to release them;
`/sieve off`, Pi session reset, and shutdown also close retained browsers.

By default HTTP GET, HEAD and OPTIONS are permitted; other methods and WebSockets
are blocked. A GET or page script can still have side effects. Origin and method
checks are guardrails, not a network sandbox: they do not pin DNS or guarantee
redirect-chain isolation. Only run tasks and visit sites you authorize. There is
no CAPTCHA bypass, password automation, file upload/download, closed-shadow-root
access, canvas vision, or arbitrary page-script generation by Jev. Before sending an observation to Jev, the readiness check waits for visible frame
documents to finish loading, content requests (scripts, stylesheets, fetch/XHR)
to finish, visible busy/loading/skeleton markers to disappear, and the observed
text, controls, links and tables to remain stable for at least 750 ms. It checks
again after every Jev choice, including `DONE`, and discards decisions when the
page changed. Streaming event connections are excluded from the pending-request
count; their visible content must still stabilize.

The readiness deadline never turns an incomplete page into a ready page.
`page_not_ready` returns `needs_attention` with `readiness` diagnostics: pending
requests, loading indicators, missing selectors, document state and stability.
It makes no further Jev choice or browser action until a subsequent ready run.
A retained session can be resumed after loading finishes. `expectText` and
`expectUrl` are also checked only against ready observations.

Generic signals cannot reveal arbitrary future timers or hydration with no
observable loading state; see the [Playwright hydration guidance](https://playwright.dev/docs/navigations#hydration). For these sites, supply known `readySelectors` or
`loadingSelectors` for the application's own readiness contract. These selectors
apply to every active page in that call; split stages into retained-session calls
when their readiness contracts differ. Continuously changing pages or long
polling requests can time out explicitly instead of producing a premature judgment.
Discovery is bounded to 160 visible controls, 80 offered controls, 16 frames and
500 pending links. Large pages can omit candidates, reported in
`truncatedCandidates`. Text is capped at 100,000 characters per snapshot and the
run's collected evidence at 8 MB. `data_limit` returns the evidence gathered so far.

To verify the complete loop with saved Pi TypeSafe credentials (incurs API usage):

```sh
node scripts/evaluate-browser.ts --live
# Include delayed network components and asynchronous pagination:
node scripts/evaluate-browser.ts --live --delayed
# Also exercise read-only navigation from example.com to IANA:
node scripts/evaluate-browser.ts --live --public
```

The regular tests use real local Chromium and mocked Jev choices. The opt-in
check uses real Jev on a fictional local search, pagination and details flow;
`--public` adds a real public website. Reported calls, latency and Jev tokens are
measurements of these tasks, not general correctness or cost-saving guarantees.

## Examples

These examples create fictional demo data in the project where you run Pi. Use a
scratch project if the demo filenames already exist. Run the file-creation commands
in a terminal in that project, then paste the indicated prompt into Pi.

In real workflows, an existing tool should produce the approved observation batch.
Do not make the main model read and recopy material solely to invoke Sieve. Exact
status fields, exit codes, and arithmetic should be handled with local code.

### Complete a bounded evidence diagnosis

This addition is available in the local checkout. Until it is released,
install that checkout in your terminal and then enter `/reload` inside Pi:

```sh
pi install /path/to/pi-sieve
```

This read-only workflow combines classification and followup evidence reads in
one call. An existing collector should produce the batches and plan. Followup
batches must use the same objective and stable item IDs. Only unresolved IDs are
sent to Jev again, across at most three batches. No shell commands are executed.

Create a fictional example in a scratch project:

```sh
mkdir -p .pi/sieve/observations .pi/sieve/diagnostics
cat > .pi/sieve/observations/queue-initial.json <<'JSON'
{"objective":"The active worker dispatches a request again after a permanent rejection.","observations":[{"id":"queue-a","text":"Two alerts mention one rejected request. Dispatch identifiers are missing; the collector sometimes duplicates alerts."}]}
JSON
cat > .pi/sieve/observations/queue-trace.json <<'JSON'
{"objective":"The active worker dispatches a request again after a permanent rejection.","observations":[{"id":"queue-a","text":"The authoritative transport ledger records two distinct sends of the same request. The second send occurs after the first returned a permanent rejection."}]}
JSON
cat > .pi/sieve/diagnostics/queue-demo.json <<'JSON'
{"initial":"queue-initial","followups":["queue-trace"]}
JSON
```

Then ask Pi:

```text
Call sieve_diagnose with source "queue-demo". Use its resolved judgments directly
and report pending evidence. Do not pre-read the observation files.
```

The result contains `status`, `reason`, `objective`, `resolved`, `pending`, and
`rounds`. Labels are probabilistic. `completed` means no item remains insufficient
under those judgments, not independently verified system correctness. On failure,
completed judgments remain and only pending evidence is returned. Cancellation
suppresses stale judgments and evidence. With Jev off, the initial batch is pending
for caller interpretation. Each request uses the configured deadline (1.5 seconds
by default), without retries. Original files remain available for verification.

### Classify operation outcomes

Create a batch:

```sh
mkdir -p .pi/sieve/observations
cat > .pi/sieve/observations/operation-demo.json <<'JSON'
{
  "objective": "Apply the requested record update.",
  "observations": [
    { "id": "request-a", "text": "The transaction committed. Sending the completion email failed afterward." },
    { "id": "request-b", "text": "The client lost its connection after sending the request. The transaction ledger has not been checked." }
  ]
}
JSON
```

Enter `/sieve on`, then paste this prompt into Pi:

```text
Call sieve_inspect with source "operation-demo" and mode "outcome".
Explain what each observation establishes about the requested update.
```

`source` is the filename without `.json`. Each observation is judged independently
as `completed`, `not_applied`, `partial`, or `unknown`. A timeout alone does not
establish whether an operation took effect. The tool does not prove overall task
completion or trigger a retry.

### Assess evidence for a hypothesis

Create a second batch:

```sh
mkdir -p .pi/sieve/observations
cat > .pi/sieve/observations/evidence-demo.json <<'JSON'
{
  "objective": "The described request applied the record update more than once.",
  "observations": [
    { "id": "audit-a", "text": "Two distinct committed update entries share the same request identifier." },
    { "id": "audit-b", "text": "The completion notification was delivered twice. No update ledger entries were retrieved." }
  ]
}
JSON
```

Paste into Pi:

```text
Call sieve_inspect with source "evidence-demo" and mode "evidence".
Explain whether each observation supports the stated hypothesis.
```

Labels are `supports`, `contradicts`, `unrelated`, or `insufficient`, relative to
that file's `objective`. This assesses each observation separately; it does not
combine them into a causal proof. Successful tool results contain `available`,
`reason`, `mode`, `objective`, and `judgments` with `id`, `label`, and `confidence`.
Labels and confidence come from the service; confidence is not a correctness guarantee.
Evidence from an explicitly different subject or scope is `unrelated`, even when
surrounding collection notes or general guidance mention the current task.
Evidence about the target that cannot resolve the hypothesis is `insufficient`.

### Retrieve a project memory

Create a Markdown file with an upload-approved description:

```sh
mkdir -p .pi/sieve/memories
cat > .pi/sieve/memories/retry-demo.md <<'MARKDOWN'
---
name: retry-demo
description: Retry checks for the fictional record-update service.
---

Check the transaction ledger before retrying a request with an unknown outcome.
Reuse the original idempotency key when a retry is justified.
MARKDOWN
```

Paste into Pi:

```text
Use sieve_search with query "retry checks after an unknown update outcome".
Summarize the returned guidance without executing any commands.
```

Command guides use the same format under `.pi/sieve/guides/`. Sieve keyword-ranks
candidate metadata, optionally asks Jev about relevance, and returns selected
bodies within a budget. Exact reference names take priority. Guides are reference
material, not commands Sieve executes; mandatory rules belong in `AGENTS.md`.

<details>
<summary>Advanced example: select a candidate action</summary>

For this fictional example, ask Pi to call `sieve_score` with the following
arguments and report the selection without executing it:

```json
{
  "context": "The update request timed out. Its transaction ledger has not been checked.",
  "question": "How much useful evidence would this action provide about whether the update committed?",
  "criteria": ["No relevant evidence", "Indirect evidence", "Direct evidence about the update"],
  "options": [
    { "id": "ledger", "content": "Inspect the transaction ledger for this request" },
    { "id": "notification", "content": "Inspect the completion notification log" }
  ]
}
```

Sieve scores each option, returns the highest-scoring option as `selected`, and
breaks ties by input order. The caller follows the selection without reranking;
Sieve itself does not execute or authorize it. Project rules and permissions still
apply. When unavailable, the result has `available: false` and `selected: null`.

Use this for substantial evidence comparisons, not obvious steps or routine tests.
Do not finish the same comparison before delegating it. This use case remains
experimental; no speed or accuracy benefit is established.

For repeated choices, save a project-authored profile with `question`, `criteria`,
and `options` under `.pi/sieve/decisions/<name>.json`, then supply only `profile`
and new `context`. Do not mix profile and inline fields. See the
[fictional decision profile](examples/decisions/payment-diagnostic.json).

</details>

### Confirm whether Jev was used

After a tool call, enter `/sieve status`:

| Reason | Meaning / next step |
| --- | --- |
| `none` | The latest Jev request succeeded. |
| `not_run` | No operation has completed since the last reset or enable action. |
| `disabled` | Jev is off; enter `/sieve on` to enable it. |
| `missing_key` | Enter `/login typesafe`, or configure the environment key. |
| `no_candidates` | Retrieval had no unnamed candidates to evaluate; explicitly named references can still be returned locally. |
| `page_limit` / `step_limit` / `depth_limit` / `data_limit` | Browsing reached a configured or fixed budget; inspect the collected evidence. |
| `missing_value` / `manual_interaction` | Supply the named non-secret field value, or resume a retained visible browser after manual login/verification. |
| `write_blocked` / `action_uncertain` | Check authorization or the observed outcome before another action. |
| `page_not_ready` | Inspect `readiness`; wait for pending components or use known application readiness selectors, then resume the session. |
| `no_progress` / `run_timeout` | The browser stopped repeated states or reached the whole-run deadline. |
| `browser_unavailable` | Install Chromium for the pinned Playwright version, then retry. |
| `navigation_error` | Chromium could not read a selected page; inspect returned pages before retrying. |
| `timeout` | The request exceeded `timeoutMs`; inspect the fallback before deciding whether to allow a longer wait. |
| `invalid_input` | Check the source name, JSON fields, unique IDs, and size limits. |
| `invalid_config` | Check `.pi/sieve.json` against the supported settings. |
| `untrusted_project` | Use Pi's normal project-trust flow before accessing project data. |
| `service_error` / `invalid_response` | Jev did not provide a usable response; the tool reports its fallback. |

For a local-only comparison, enter `/sieve off` and repeat an inspection or search
prompt. No Jev request is made. This confirms the mode change, not relative accuracy.
If `/sieve` is unknown, check `pi list` in your terminal and `/reload` in Pi.

## Configuration

Configuration is optional. Create `.pi/sieve.json` in the target project, or merge
these settings into an existing file:

```json
{
  "enabled": true,
  "model": "jev-1.13.0",
  "timeoutMs": 1500
}
```

Changes apply to the next tool call. Keys and alternate API endpoints are not
accepted here. Unsupported fields and invalid values stop the operation.

| Setting | Default | Applies to |
| --- | --- | --- |
| `enabled` | `true` | All tools; `/sieve on` or `off` overrides it for the session. |
| `model` | `jev-1.13.0` | All Jev requests. |
| `timeoutMs` | `1500` | Jev requests other than browsing; browsing uses `decisionTimeoutMs`. |
| `maxCandidates` | `40` | Retrieval shortlist and per-batch inspection/diagnosis item limit; batches also cap at 40. |
| `memoryDirs` | `[".pi/sieve/memories"]` | Retrieval. |
| `guideDirs` | `[".pi/sieve/guides"]` | Retrieval. |
| `maxDocuments` | `6` | Maximum returned memories and guides combined. |
| `contextChars` | `8000` | Returned reference character budget. |
| `includeThreshold` | `0.5` | Relevance probability for unnamed references. |

Inspection files are limited to 32 KiB, 40 observations, 4,000 characters per
observation, and 2,000 for the objective. Scoring accepts 1–40 options and 2–10
rubric levels within a 64,000-byte request limit. Retrieval queries are limited to
8,000 characters; Markdown files over 64 KiB are skipped. Symlinks are not loaded.
An oversized reference body becomes a source pointer rather than a partial guide.
Timeouts and relevance thresholds are experimental defaults, not performance guarantees.

## Data and credentials

- Inspection and diagnosis send the full objective and evaluated observation text to TypeSafe. Place only
  upload-approved data in the dedicated directory; Sieve does not redact its text.
- Retrieval sends the model-written query and authored candidate summaries, not
  reference bodies. Selected bodies go to your main-model provider.
- Scoring sends supplied context and the resolved question, rubric, and options.
  Model-written arguments can include information extracted from your conversation.
- Browsing sends the goal, bounded page text, control labels and state, input value
  labels, recent actions, and prior page excerpts to TypeSafe. It uses an isolated
  browser; optional retained sessions hold cookies in memory. Collected evidence
  is saved under `.pi/sieve/browser-runs/`, and inline results enter Pi session storage.

Credentials use Pi's resolver: saved TypeSafe credentials take precedence over
`TYPESAFE_API_KEY`. For non-interactive use, set that variable before starting Pi.
Sieve does not load `.env` files. Pi also supports secret-manager commands in
`auth.json`; see [Pi authentication](https://pi.dev/docs/latest/providers#key-resolution).
Pi stores literal keys as plain text, and its login dialog may display entered
text. Never put credentials in prompts, demo files, or project configuration.

Sieve adds no telemetry or conversation cache. Tool results, including raw fallback
observations, can be saved in Pi sessions. Status output omits request text and raw
service errors. To keep project data private, add `.pi/sieve/` and `.pi/sieve.json`
to that project's `.gitignore`. See [PRIVACY.md](PRIVACY.md) for full boundaries.

## Fallbacks and cache behavior

For valid inputs, missing credentials, disabled mode, timeouts, and unusable
responses return raw observations for inspection, bounded local results for
retrieval, or no scoring selection. There are no automatic retries. Invalid input,
invalid configuration, and untrusted projects return no private content.
Diagnosis retains resolved judgments and returns only pending evidence on failure
or exhaustion. `needs_evidence` is a semantic escalation, not a provider error.
Cancellation returns no stale results. New input and mode changes cancel pending
requests; session changes and reloads also reset mode overrides and diagnostics.

Sieve keeps its tool definitions fixed and appends ordinary tool messages. It does
not rewrite existing history or filter other skills and tools. This preserves
existing request prefixes from Sieve-induced changes, but new results still add
input, and provider cache hits depend on other factors. Cache hits are not guaranteed.

## Evaluation

An exploratory semantic-component comparison with Sol medium recorded **20.4%
fewer main-model tokens** (63,760 → 50,728, including cached input). Jev separately
used 42,105 input and 7,149 output tokens. Raw text was replaced by compact labels;
both arms still made two main-model requests per stage. Outcome agreement was
72/72 in both arms; evidence agreement was 72/72 versus 69/72, repeating one
label-boundary disagreement and yielding 0/3 strict Jev evidence-run successes.

These are 12 runs over 48 distinct authored observations, not completed coding
tasks. The experiment used a 10-second timeout; one Jev call exceeded the 1.5-second
default. No stable speed or total monetary-cost gain is established. See
[Pi Sieve Bench](https://github.com/terencedotl/pi-sieve-bench) for the method,
sanitized per-run data, and limitations.

## More installation options

Install only for the current project:

```sh
pi install -l git:github.com/terencedotl/pi-sieve
```

Pin the published version:

```sh
sieve_version=v1.0.0
pi install "git:github.com/terencedotl/pi-sieve@$sieve_version"
```

Pinned installs stay on that tag; explicitly install a new tag to advance. Add
`-l` for project-only installs or removal. Reload Pi after changing installations.
To remove a saved credential, use `/logout` and select TypeSafe. Uninstalling does
not remove credentials; an environment key remains usable after logout.
No npm release is available. See [Pi packages](https://pi.dev/docs/latest/packages).

## Development, releases, and license

For a local checkout:

```sh
git clone https://github.com/terencedotl/pi-sieve.git
cd pi-sieve
npm ci --ignore-scripts
pi -e ./src/index.ts
```

This loads the extension for one session. Use `pi install .` for a persistent local
installation and keep that checkout in place. See [CONTRIBUTING.md](CONTRIBUTING.md)
for checks, architecture, and release instructions.

[GitHub Releases](https://github.com/terencedotl/pi-sieve/releases) describe published
versions; the current release is [v1.0.0](https://github.com/terencedotl/pi-sieve/releases/tag/v1.0.0).
Public tool interfaces, configuration, and commands follow semantic versioning
within 1.x; model judgments and performance are not correctness or speed guarantees.

Licensed under [Apache-2.0](LICENSE). Independent of Pi and TypeSafe.
