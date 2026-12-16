# Future features: ideas not yet in the plan

A **parking place for ideas**: nothing here is decided, scheduled or built. Each idea is reviewed with the user one by one; an approved idea moves into `PLAN.md` and is removed from here. Rejected ideas stay, marked, so they are not proposed again.

**Status values:** 💡 idea, not discussed · 🗣️ discussed, open questions · ✅ approved, move to `PLAN.md` · ❌ rejected.

## 1. Code navigation for Claude (requested 2026-11-05)

**Moved to `PLAN.md` 2026-11-05 (approved):** the approach, tools, design rules and delivery (an MCP server of our own); `PLAN.md` section 8 and stage 5. Scope there: JavaScript and React only.

**Still here (not yet reviewed):**

### 1.1 Navigation results shown in the chat — ✅ approved 2026-11-08, built 2026-11-09 (`PLAN.md` section 9)
The chat renders a navigation call as a compact Hebrew card ("מקומות שימוש של X: 12 תוצאות") whose lines open the file at that line in the editor. Gives the user the same view Claude has. Open: whether the chat already makes `path:line` clickable.

### 1.2 Other helpers — repository map stays 💡 (decided 2026-11-08: waits for a stronger model with the servers installed); "open at symbol" ✅ built 2026-11-09 as an explicit "פתיחה בעורך" button on tool rows (changed from the earlier setting, off by default; not a model tool, a tool would grow the context; `PLAN.md` section 9)
- **Repository map:** ❌ rejected 2026-11-24 (GUI-only rule, user 2026-11-24: the extension is only a GUI for the CLI). one call that returns folders plus the top-level symbols per file, so Claude can orient itself cheaply. Open: worth a tool, given that `Glob` and `documentSymbols` exist?
- **Open at symbol:** `openFile` that jumps to a symbol, so the user sees what Claude is looking at.

### 1.3 Considered and left out — reviewed 2026-11-08: rename/refactor stays open until after the navigation checks; `signatureHelp` waits for a stronger model; MCP resources through `@` (section 3.3) stay open until `dev/check-at-mention.txt` is run
- **Rename / refactor through providers** ❌ rejected 2026-11-24 (GUI-only rule, user 2026-11-24: the extension is only a GUI for the CLI). (`vscode.executeDocumentRenameProvider`): edits must go through the per-block approval flow of package F, so this is not proposed.
- **`signatureHelp`:** overlaps `hover`; skipped on 2026-11-05.

## 2. .NET support (requested 2026-11-05)

**Background:** the user works in JS/React and in C# on .NET 6. JS/React navigation works in VS Code (`PLAN.md` section 8); C# has none because no C# extension is installed, and the .NET work is probably done in Visual Studio 2022. Depends on the extension (the core), after the base packages. Nothing decided. Constraint: no internet (`AGENT_CONTEXT.md`); files can be brought in, no network installs.

### 2.1 Option A: C# navigation inside VS Code through a C# extension — ❌ rejected 2026-11-24 (GUI-only rule, user 2026-11-24: the extension is only a GUI for the CLI)
- Bring a C# extension in as a `.vsix` file and install it by hand ("Install from VSIX"). Candidate: the open-source community build `muhammad-sammy.csharp` from open-vsx.org (from memory, **not verified**). The Microsoft C# extension is another candidate; C# Dev Kit is not suitable (licence and sign-in).
- Once it works, the navigation tools in `PLAN.md` section 8 (`findReferences`, `goToDefinition`, and so on) cover `.cs` files with **no work on our side**, because they use VS Code's providers.
- **To check before relying on it:** that the version is compatible with VS Code 1.91.1; that the file bundles its language-server binaries (a platform-specific build, for example `win32-x64`) instead of downloading them on first run; that it works with the installed .NET SDK; and the licence terms of the chosen build.
- **Test on the user's machine:** open a .NET project folder and a `.cs` file, then `F12` (go to definition), `Shift+F12` (find all references), hover. Send the C# / OmniSharp log from the Output panel if it fails.
- Cost to us: almost none (documentation and a check). Cost to the user: one file brought in and installed by hand.

### 2.2 Option B: port the extension to Visual Studio 2022 — 💡 (large, far future)
- **What it means:** a new, separate product, not a conversion: a Visual Studio extension (VSIX, C# with the Visual Studio SDK) is a different technology, so most would be rewritten. A port plan exists: `vs2022/PLAN.md`.
- **What could be reused:** the knowledge of the CLI protocol (`stream-json`, control messages, `DEPENDENCIES.md`) and, probably, the chat UI in `webview/` (HTML/JS/CSS), hosted in a WebView2 control. The hosting itself is **unverified**.
- **What would not carry over:** everything under `src/` that uses the VS Code API (panels, commands, settings, diff view, mentions, history).
- **What Visual Studio would give:** Roslyn-based C# navigation natively (go to definition, references, symbols) through the Visual Studio SDK, without an extra extension.
- **Conflicts with the project's principles and the no-internet rule:**
  - The principle "plain JS, no build, no npm" does not hold; this needs a C# project and a build.
  - Building needs the Visual Studio SDK workload and NuGet packages. Without internet they would have to be brought in as files (an exception under the library rule). **Unknown** whether this is practical.
  - Two products to maintain.
- **Cheaper middle ground to consider first:** keep working in VS Code for AI work and use Option A for navigation, leaving Visual Studio for building and debugging.
- **Questions for the user:** is the goal to have Claude inside Visual Studio itself, or only to have C# navigation for Claude? If the second, Option A is enough.

### 2.3 Option C: do nothing for C# — 💡
Claude keeps using `Grep`, `Glob` and `Read` on `.cs` files, as today.

### 2.4 Open questions
1. Is C# worth any effort now, or does it wait until the JS tools (`PLAN.md` section 8) are built?
2. If A: can the user bring in a `.vsix` and run the F12 check?
3. If B: is the goal Claude inside Visual Studio, or only C# navigation?

## 3. MCP bridging: use and per-session on/off only (requested 2026-11-05)

**Principle (user, 2026-11-05):** the extension is only a **bridge** to the CLI. It gives access to **using** MCP servers and to **turning them on or off in a session**. It does **not** edit MCP configuration. (Earlier in the same conversation the user asked for "everything the CLI has, bridged"; the user then withdrew the editing part.)

### 3.1 What already exists (package E, `src/mcp/`) — for reference
- A dialog that lists the servers with their status, enable/disable (`mcp_toggle`), reconnect (`mcp_reconnect`), and **add/remove** through `claude mcp add/remove`. Verified only by unit tests, not in real VS Code.
- The CLI loads the servers from its own configuration; the extension stores nothing.

### 3.2 Conflict with the new principle — ✅ decided 2026-11-05: keep add/remove as it is (option B); no new editing features are added
- **Add/remove** is editing, so it conflicts with "use and on/off only". Options: (A) remove the add/remove buttons from the dialog and keep list, status, enable/disable and reconnect; (B) keep add/remove as it is; (C) hide them behind a setting. Not decided. The `PLAN.md` stage 5 row ("A full management dialog, including add and remove from the UI") would change accordingly.

### 3.3 Candidate bridging of **using** MCP — reviewed 2026-11-05: the tool list (read-only), prompts as slash commands and the per-session on/off check are ✅ **moved to `PLAN.md`** (stage 5 MCP row, section 6 item 12); **resources through `@` were not chosen and stay 💡** (none verified against the real CLI)
- **Tools of each server, read-only:** show a server's tool list in the dialog (the `mcp_status` response already carries a tool list, `DEPENDENCIES.md` row 15). Permission cards for MCP tool calls already work through `can_use_tool`.
- **Prompts as slash commands:** MCP prompts are exposed by the CLI as slash commands; they should appear in the grouped `/` menu. Unverified whether they arrive in the `initialize` response in stream-json mode.
- **Resources through `@`:** ❌ rejected 2026-11-24 (GUI-only rule, user 2026-11-24: the extension is only a GUI for the CLI). attach an MCP resource from a server with `@`. Unverified: the `@path` text is not expanded by the CLI in stream-json mode (`FIXES.md` F-4), so a resource mention probably needs the extension to fetch it some other way, which may not be possible as a pure bridge.
- **Per-session on/off:** exists (`mcp_toggle`); "per session" means it applies to the running conversation and is not saved. To check: that a toggle is not written to the CLI's configuration.
- **Our own server for package H** (`PLAN.md` section 8) is passed per launch with `--mcp-config`. It is not editing: nothing is stored.

## 4. Small context, speed and focus for the weak local model (requested 2026-11-09)

The user's three problems: (1) the context window is small (64,000; local qwen3.8:27b through LiteLLM over Ollama), so context must stay minimal and precise; (2) execution is very slow, so the model must reach what it needs in few steps; (3) the model is weak, so it must be kept focused. Guiding idea: give the model less, and exactly what it needs. All items are 💡 (not yet decided).

### 4.1 Context

- **4.1b Short system prompt for a weak model — ❌ rejected 2026-11-24 (user: an own system-prompt setting is not wanted; short instructions go through CLI output styles, `M-4`) (needs a check first):** `--system-prompt` replacing Claude Code's long one. Check: the flag works on CLI 2.1.246.
- **4.1f Short project-instructions template (CLAUDE.md) — ❌ rejected 2026-11-24 (GUI-only rule, user 2026-11-24: the extension is only a GUI for the CLI):** every line is sent with each message, so keep it short. Docs only.
- **4.1g Reduce the autocompact buffer, if the CLI allows it — ✅ check only (user 2026-11-24): a check file for the work machine; a `SETUP.md` line if it works, no extension code (unverified):** the usage card on the work machine shows an autocompact buffer of 33,000 of 64,000 tokens (51.6%), so only about 31,000 are left for the conversation. Check: whether the CLI accepts a smaller buffer (a setting or environment variable; no name found yet). *Evidence 2026-11-09:* the user's usage card (`dev/must-check.txt` section 6; `DEPENDENCIES.md` row 44).

### 4.2 Speed

- **4.2a Keep the model loaded — ❌ rejected 2026-11-24 (GUI-only rule, user 2026-11-24: the extension is only a GUI for the CLI):** cold load takes 285 s and the model is unloaded after ~5 min. Set `keep_alive` without limit in the gateway/Ollama config, or send a small periodic ping from the extension. Probably the biggest time saving.
- **4.2b Stable prefix — ❌ rejected 2026-11-24 (GUI-only rule, user 2026-11-24: the extension is only a GUI for the CLI) (needs a check first):** Ollama can reuse the cached prefix computation if the system prompt and tools do not change between messages, dynamic context (chips, selection) goes at the end of the message, and the window size stays constant. Check: confirm today's behavior.
- **4.2d Repository map — ❌ rejected 2026-11-24 (GUI-only rule, user 2026-11-24: the extension is only a GUI for the CLI):** already in section 1.2; stronger rationale now: one call returns the project structure instead of chains of Glob/Grep.
- **4.2e "Problems in file" tool — ✅ approved 2026-11-17 as `M-1` part (a), `PLAN.md` section 11 — **built 2026-11-23 as the ninth nav tool `getDiagnostics` (unit-tested only, not seen in real VS Code):** in our navigation MCP server (`vscode.languages.getDiagnostics`), so the model sees the editor's errors without running a build. *Evidence 2026-11-09:* the official extension feeds diagnostics to the model through SDK hooks around Edit (`DEPENDENCIES.md` row 42).

### 4.3 Focus

- **4.3b Plan, then one step at a time — ❌ rejected 2026-11-24 (GUI-only rule, user 2026-11-24: the extension is only a GUI for the CLI):** plan in plan mode, then run each step in a fresh conversation containing only the plan.
- **4.3d Edit-by-symbol-name tool — ❌ rejected 2026-11-24 (GUI-only rule, user 2026-11-24: the extension is only a GUI for the CLI) (needs a user decision):** replace a function body by name instead of Edit's exact `old_string` match, which weak models often fail. Decision: an edit through MCP bypasses the per-block approval flow (package F). See also the rename/refactor note in 1.3.
- **4.3e Automatic feedback after an edit — ✅ approved 2026-11-17 as `M-1` part (b), way (2) below, `PLAN.md` section 11 — **built 2026-11-23 (unit-tested only); the same-turn hook upgrade stays pending:** the editor's diagnostics for the edited file go back to the model automatically. *Evidence 2026-11-09:* the official extension does this (baseline diagnostics captured before Edit, new ones after; `DEPENDENCIES.md` row 42); new candidate, via SDK hooks, pending the user's decision. *Per-file count 2026-11-09:* the official `extension.js` itself contains getDiagnostics/openDiff/mcp_message/claude-vscode, so it implements them through its `claude-vscode` SDK MCP server. Two ways for us: (1) like the official one, an SDK MCP server plus hooks around Edit (protocol unverified on CLI 2.1.246); (2) recommended: a "problems in file" tool in our nav MCP server (4.2e) and, after each edit, the new diagnostics sent as an English text block before the next message (channels that already work). Pending the user.
- **4.3f Instructions in English — 💡:** Hebrew costs 2-3x the tokens and local models follow English instructions better; the UI stays Hebrew, model-facing instructions are English.
- **4.3g Approve and implement after plan mode — ❌ rejected 2026-11-24 (GUI-only rule, user 2026-11-24: the extension is only a GUI for the CLI) (proposal to the user, not decided):** after a plan-mode turn, an "approve and implement" button switches to default mode and sends "Implement the plan above.". `/plan open` falls back to the last plan-mode assistant message when no `ExitPlanMode` arrives. *Evidence 2026-11-09:* `ExitPlanMode` did not arrive on the work machine, so the plan-approval buttons are dropped (`DEPENDENCIES.md` row 43; `PLAN.md` section 6 item 3).

## 5. Product proposal of 2026-11-17 (comparison with the official extension 2.1.322)

`PRODUCT_PROPOSAL.md` (Hebrew) holds about 45 proposals with ids, grouped L (local slow/weak model), M (what the model receives), P (unused CLI control requests), R (change review), Q (small improvements), X (extensions), A (architecture). **Decided 2026-11-17 and moved to `PLAN.md` section 11:** the `L-1` indicator, `M-1`, `R-1`, the control-request probe. **All the others are 💡, not yet discussed;** they stay in that document and are reviewed with the user one by one (user decision 2026-11-17). Its appendix A holds the absorbed 2026-11-10 review. Several items there restated ideas from section 4 above. 4.2e and 4.3e were approved as `M-1`. **Removed 2026-11-24 (user):** every proposal with no counterpart in the official extension (`L-2` to `L-9`, `M-2`, `M-5`, `M-7`, `M-8`, `X-2`, `A-5`), and with them the matching ideas here: 4.1a, 4.1c, 4.3c (`M-2`), 4.1d (`L-7`), 4.1e (`L-6`), 4.2c (`M-8`), 4.3a (`M-5`), the 4.4 order that ranked them, and section 6 (external components, `A-5`). The remaining section-4 ideas are not ranked.

## 6. Refresh the context gauge on demand and during a turn (requested 2026-12-03)

**Status:** 💡 requested by the user, not yet reviewed. A GUI-only change (it only asks the CLI for a number it already gives), so it does not conflict with the GUI-only rule of 2026-11-24.

**Today:** the usage gauge (context window fill, not the plan quota) is recalculated only after `initialize` (also after a model switch) and after each turn's `result` (`refreshContextMeter`, `src/panels/context-meter.js`; called from `src/panels/conversation.js`). During a turn it shows the value from the end of the previous turn.

**Request:** the window should be recalculated on every click, also in the middle of a conversation / turn.

- **6.1 Refresh on click or hover of the gauge:** the webview (`webview/chat/usage-gauge.js`, `open()`) posts a message to the host, which calls `refreshContextMeter`. Small and safe; the card shows the new numbers when the answer arrives. **Status 2026-12-07: ✅ built, unit-tested only (440/440), awaiting the real VS Code check.** Every card open (hover or click), at most once per 2 s; full refresh between turns, CLI only during a turn; no spinner. `DECISIONS.md` 2026-12-07.
- **6.2 Optional: automatic refresh during a turn:** for example after each tool use ends, throttled to one request per few seconds, so the gauge moves while Claude works. **Status 2026-12-03: ✅ built (event-driven, user request), unit-tested only (435/435), awaiting the real-CLI check** (item 2 below). 6.1 (refresh on open) is built 2026-12-07, see above. If the real CLI's number does not grow between messages inside a tool-using turn, drop 6.2 (the code is `isMidTurnEvent`, `createThrottle`, `refreshMidTurn` in `src/panels/context-meter.js` and the hook in `src/panels/conversation.js`). Details: `spec.md` "Usage gauge", `DECISIONS.md` 2026-12-03.
- **Probe result (2026-12-03, real CLI, local model qwen3.8:27b through the gateway; script `dev/probe-context-midturn.js.txt`, not committed):**
  - The CLI **does answer `get_context_usage` while a turn is running**: 60 requests, one every 2 s over 120 s, each answered in about 110 ms (some 500 ms). Cheap, so it can be asked often.
  - The number **does change at the start of a turn**: `Messages` went from 8 to 1,926 tokens (total 17,964 -> 19,882) as soon as the user message was sent, before any output; the other categories (System prompt 1,463, System tools 14,317, Skills 2,176) did not move. The jump (about 1,900) is more than the typed text, probably the context the CLI adds to the first message (not verified).
  - While one answer was being written the value **did not change for 120 s**, so the CLI counts messages that are in the conversation, not the text still streaming. **Not shown by the probe:** whether it grows after a finished assistant message or a tool result inside one turn. Both runs never finished a turn (the 27B model did not finish 300 lines in 120 s; the second run got no stream event at all), so the probe cannot answer it. Without `CLAUDE_CODE_MAX_CONTEXT_TOKENS` the CLI logged `unrecognized_model` and assumed about 1,000,000.
- **What to do (proposed by Claude, not yet approved by the user, not built):**
  1. **Build 6.2 event-driven, not on a timer:** call `refreshContextMeter` after each completed assistant message and each tool result while a turn runs, throttled to one request per 2-3 s (a trailing call so the last one is not lost). Read `/api/ps` only once per turn (the window does not change mid-turn), so the extra calls cost only the CLI request. Make it a small change in `src/panels/context-meter.js` plus the hook in `src/panels/conversation.js`; numbers stay from the CLI only (GUI-only rule).
  2. **Verify in the extension itself** with a turn that uses tools (for example "read three files and summarise"): the gauge should step up between tool uses. If it only moves at the end of the turn, the CLI does not count intermediate messages and 6.2 gives nothing; drop it and keep 6.1.
  3. **Do 6.1 (refresh on click) regardless**: it does not depend on the probe. ✅ Done 2026-12-07.
  4. **Not planned:** growing the number while one answer streams. The CLI does not report it; estimating it would be the extension adding its own number. A reconsideration needs the `usage` field of the stream events first (totals only, no categories).
- **Not part of this item:** the plan quota (5-hour / weekly) is not shown anywhere in the extension; showing it would be a separate idea and needs a check of what the CLI exposes.

## 7. Show the CLI's compaction progress in the chat (requested 2026-12-03)

**Status:** 💡 requested by the user, not yet reviewed. **Rule (user, 2026-12-03): display only what the CLI itself reports; the extension adds nothing of its own** (no own timer, no own percentage, no own before/after summary).

**What the CLI's terminal shows during `/compact`** (user's screenshot): `Compacting conversation… (32s)`, a progress bar with a percentage (31%), and a tip line.

**Today in the extension:** only the spinner word "מכווץ את ההקשר" while the CLI sends `system` / `status: compacting` (`webview/chat/app.js` `STATUS_VERBS`; `src/panels/event-translator.js:106`).

- **Idea:** show in the chat the same information the CLI gives (the elapsed seconds and the progress percentage, and the progress bar built from it), exactly as reported, nothing computed by us.
- **To check first (not verified):** whether `--output-format stream-json` carries any of it at all (elapsed time, progress value, tip). The terminal UI may compute it internally. Log every event during `/compact` and during an automatic compaction on CLI 2.1.246. **If the stream carries no such value, there is nothing to show and the idea is dropped** (no fallback of our own).
- **Related:** when the CLI compacts on its own (autocompact) depends on the window it believes it has: see section 6 and the `CLAUDE_CODE_MAX_CONTEXT_TOKENS` mismatch found on 2026-12-03 (CLI assumed 1,000,000, Ollama's real window 64,000).
