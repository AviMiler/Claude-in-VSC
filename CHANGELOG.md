# Changelog

Newest first. Each entry: what changed + why. Dates are commit dates. "Verified" lines record the test state at the time; what is still not verified is consolidated in `spec.md` "Verification status".

Older entries: CHANGELOG-archive.md.

## 2026-12-10 (show all CLI activity)
- Thread rows for every CLI event, setting `showAllActivity` on by default. Field names then checked against SDK 0.3.246 types and the 2.1.246 binary (`DEPENDENCIES.md` 48): fixed `api_retry`, user-line flags, added 13 system rows; unit and preview only.

## 2026-12-09 (A-4: build id in the log)
- `dev/build-vsix.py` stamps the commit id (`-dirty` if tracked files changed) into the vsix only; the log's first line is now `[settings] activated (build <id|dev>, VS Code X)`. Extended the Python packager, not a new npm script (`DECISIONS.md`). Unit-tested only (564/564).

## 2026-12-09 (mask JSON secrets in the log)
- `redact` masks secret-named JSON string values (`"…TOKEN/KEY/SECRET/PASSWORD/AUTH…":"…"`, plain and escaped), so the `start` and `--settings env` lines no longer leak a token. `describeCall` uses the same escape-aware mask (a value with `"` or `\` leaked its tail; hyphenated keys were missed). Over-masks keys like `MAX_CONTEXT_TOKENS`, by design. Unit-tested only (549/549).

## 2026-12-09 (log the exact CLI call)
- The chat process logs, under `spawn`, the exact call before it starts: resolved executable, every argument (nav `--mcp-config` included), cwd, cmd.exe wrap; `-e` values, Bearer tokens and secret-named JSON values masked. Taken from the old `cli-connection-logs` branch (its message-text logging was left out: `spec.md` forbids message text in the log). Unit-tested only (537/537).

## 2026-12-08 (docs: A-3 already fixed)
- Re-checked A-3: both bugs (chip resent after compaction; replay-log cap) were fixed in `ff25b10` (2026-11-23). `PRODUCT_PROPOSAL.md` updated; no code change. Suite 533/533.

## 2026-12-08 (CRLF review fix)
- Block review and R-2 "approve my version" now work in LF like the CLI's Edit tool, so multi-line edits on CRLF files are found and the CLI keeps CRLF (`DEPENDENCIES.md` 22b). Unit-tested only (541/541).

## 2026-12-08 (M-4 output-style picker)
- `/output-style` lists the CLI's styles; a pick restarts the CLI with `outputStyle` in `--settings` + `--resume`, current conversation only. Local command names are now exempt from the terminal-only check. Unit-tested only (533/533).

## 2026-12-07 (docs: R-4 / M-4 / X-3 probe results)
- Recorded the CLI 2.1.246 probe (`DEPENDENCIES.md` row 47): X-3 has `--worktree`; M-4 output styles exist but do not shrink the system prompt; R-4 live output is not sent (waits for an upgrade). `PLAN.md` section 11 and `AGENT_CONTEXT.md` updated.

## 2026-12-07 (R-2: edit the proposal in the diff)
- The block review's proposed side is editable (in-memory `claude-local-edit`, quiet save); "אשר את הגרסה שלי" sends the user's text through `updatedInput`. The model is not told of the change (CLI limit, `DEPENDENCIES.md` 22a). Unit-tested only; `DECISIONS.md` 2026-12-07.

## 2026-12-07 (context gauge refreshes when its card opens)
- Opening the usage card (hover or click) asks for a fresh reading, at most once per 2 s: CLI + `/api/ps` between turns, CLI only during a turn; no loading indicator (FUTURE_FEATURES 6.1, user decisions). Unit-tested only. `DECISIONS.md` 2026-12-07.

## 2026-12-03 (context gauge refreshes during a turn)
- While a turn runs the gauge asks the CLI after each assistant message and tool result (throttled 2.5 s, trailing call; no `/api/ps` read mid-turn; `context-meter.js`, `conversation.js`); user request. Verified: suite 435/435; unit-tested only, real-CLI growth inside a tool turn unverified (drop if not); 6.1 still open. `DECISIONS.md` 2026-12-03.

## 2026-12-03 (docs: context gauge during a turn, probe result)
- `FUTURE_FEATURES.md` section 6: recorded the probe of `get_context_usage` during a running turn on the real CLI (answers in about 110 ms; `Messages` jumps at turn start; no change while one answer streams; intermediate messages not yet shown) and the plan: build 6.2 event-driven, verify in the extension with a tool turn, do 6.1 regardless. Docs only; no code changed.

## 2026-11-24 (Q-9: search)
- Search in the open conversation: `Ctrl+F` in the chat or `/find` opens a bar (`webview/chat/find.js`, pure part `find-logic.js`); all matches are highlighted with the CSS Custom Highlight API, Enter / Shift+Enter move, Esc closes. Reads the page text only.
- The drawer's search box now also matches words inside past conversations: after 300 ms it asks the host (`searchSessions`), which reads the CLI's transcript files read-only (user and assistant text only, newest 300 files, each up to 20 MB) and returns matching ids; title matches still show at once. Stale answers are dropped by `seq`. Verified: 4 new unit tests (incl. a real temp transcript folder), suite 428/428; the bar, the highlights and the drawer were not seen in real VS Code.

## 2026-11-24 (P-3: run a Bash tool in the background)
- A running Bash tool row gets a "לרקע" button (hidden once the tool ends or when it was already started with `run_in_background`): it sends the control request `background_tasks {tool_use_id}` (supported on CLI 2.1.246 per `DEPENDENCIES.md` row 45, but that row was probed with a dummy id only). `backgrounded:false` or a refusal shows a notice; the new task then appears in the existing background-task bar. `dev/fake-claude.js` answers the request. Verified: unit test, suite 424/424; **not tried on a really running command**: the answer shape `{backgrounded}` on a live tool is unconfirmed.

## 2026-11-24 (Q-8: open the project CLAUDE.md)
- `/claudemd` in the `/` menu and the command `claude-local.openClaudeMd` open `<cwd>/CLAUDE.md`; when it is missing a message offers to create it (a short English template) and opens it. No file or folder open: a notice. No token count (user decision). Logic in `src/panels/claude-md.js`. Verified: 3 unit tests, suite 423/423; the real message box and editor not tried.

## 2026-11-24 (Q-6: live status-bar item)
- The `✻ Claude` status-bar item now shows the state of the open conversations: `Claude · m:ss` while working (oldest running turn, count if several), `ממתין לאישור` while a permission waits, `הסתיים` for 8 s after the last turn ends or while a finished turn is unread. Pure logic in `src/panels/status-summary.js`; `registry.conversations()` added; the item repaints on registry changes plus a 1 s tick only while working. Verified: 7 new unit tests, suite 420/420; not seen in real VS Code.

## 2026-11-24 (Q-5: focus view toggle)
- `/focus` in the `/` menu and the command `claude-local.focusView` (shortcut Ctrl+Alt+F, only when the Claude chat has focus, so it cannot clash elsewhere) toggle the focus view for the open conversation; not stored (the `focusView` setting is the start state). Focus view now keeps visible the task list (`TodoWrite`, class `tl-todo`) and a tool that is still running; permission cards and questions were already outside the hidden rows. Verified: unit tests, suite 413/413; not seen in real VS Code.

## 2026-11-24 (Q-7: own font sizes)
- New settings `claudeLocal.chatFontSize` and `claudeLocal.codeFontSize` (8-32 px, `0` = follow VS Code): applied as CSS variables `--cl-user-font` / `--cl-user-code` on the body (`webview/chat/display.js`, fallbacks in `chat.css`). Covers chat text and code/tool-output blocks; fixed-px UI chrome is unchanged. Verified: unit tests, suite 412/412; not seen in real VS Code.

## 2026-11-24 (Q-1: initial permission mode)
- New setting `claudeLocal.defaultPermissionMode` (default/acceptEdits/plan/bypassPermissions): the mode a new conversation starts in, passed to the CLI as `--permission-mode`. `bypassPermissions` needs `allowDangerouslySkipPermissions`, else `default`; junk falls back to `default`. `initialPermissionMode()` in `src/cli/args.js`. Verified: unit test, suite 411/411; not tried in real VS Code or the real CLI.

## 2026-11-24 (docs: GUI-only rule)
- One-by-one review of the remaining proposals recorded in `PLAN.md` section 11 and `DECISIONS.md`: build P-3, Q-1, Q-5, Q-6, Q-7, Q-8 (open only), Q-9, R-2; R-4, M-4, X-3 after a CLI check; M-6, X-4, Q-4 wait for an upgrade; 4.1g check only; P-1, 4.1b rejected; built features stay.
- User rule: the extension is only a GUI for the CLI; items that do not come from the CLI are rejected. Removed from `PRODUCT_PROPOSAL.md`: P-1, P-2/R-3, P-4, P-5, Q-2, Q-3, Q-10, X-1, X-5, X-6. Marked ❌ in `FUTURE_FEATURES.md`: 1.2 repository map, 1.3 rename, 2.1, 3.3 resources, 4.1f, 4.2a, 4.2b, 4.2d, 4.3b, 4.3d, 4.3g. The M-1 hook upgrade is dropped. Recorded in `PLAN.md` section 11, `DECISIONS.md`, `AGENT_CONTEXT.md` constraints.

## 2026-11-24 (docs: plan trimmed to gaps against the official extension)
- User decision: proposals with no counterpart in the official extension are removed from the plan: `L-2` to `L-9`, `M-2`, `M-5`, `M-7`, `M-8`, `X-2`, `A-5`. Deleted from `PRODUCT_PROPOSAL.md` section 5 (with a dated note; later sections keep historical mentions), matching ideas removed from `FUTURE_FEATURES.md` (4.1a, 4.1c, 4.1d, 4.1e, 4.2c, 4.3a, 4.3c, order 4.4, section 6). `A-1` and `A-2` kept. Recorded in `PLAN.md` section 11 and `DECISIONS.md`.

## 2026-11-24 (dev: VSIX build script)
- New `dev/build-vsix.py`: packs the git-tracked files minus `.vscodeignore` and the repo docs into `dist/<name>-<version>.vsix` without npm or vsce (`python dev/build-vsix.py`, then `code --install-extension dist/<file>.vsix --force`). `.gitignore` ignores `/dist/`. Why: installing on the work machine without network tools. Not yet installed from a built VSIX.

## 2026-11-24 (M-3: guidance toward the navigation tools)
- Two-three English lines go to the model through `appendSystemPrompt` in the `initialize` control request, only when the nav server started and the new setting `claudeLocal.navGuidance` (default on, applies from a new conversation) is on. Why: a weak local model picks `Grep`/`Read` from habit, so the nine nav tools were rarely used (`PRODUCT_PROPOSAL.md` M-3). New `src/mcp/nav-guidance.js` (`NAV_GUIDANCE`, `initializePayload`), `src/cli/process.js` (`request()` accepts a function payload evaluated when written; `write(item)`; `this.nav` set before spawn; spawn failure with nav finishes the process so `initialize` never hangs), `src/panels/conversation.js`, `src/util/settings.js`, `package.json`, `test/nav-guidance.test.js`.
- Deviation from the plan: the first build deferred `initialize` behind a `navReady` promise; verify-agent found a user message could reach the CLI before `initialize`, so it was replaced by the lazy payload and `initialize` is strictly first. Suite 410/410, verify-agent GO after one NO-GO round; unit-tested only, not run in real VS Code or the real CLI.
- Not measured yet: count `mcp__claude-local-nav__*` calls against `Grep`/`Read` in the log with the setting on versus off. Known limit: the text is fixed per conversation (an MCP-panel toggle of `claude-local-nav` mid-conversation does not change it). Decision: `DECISIONS.md` 2026-11-24.

## 2026-11-24 (R-1: per-block approval buttons; context window per model, L-1, telemetry off)
Two features merged into `develop` (R-1 `9cef7be`, window/L-1 `07b6871`). Whole suite after the merge: 403/403 (R-1 alone 374; window work 316 -> 345).

### R-1: per-block approval buttons through the comments API
- **Added:** `src/diff/block-state.js` (pure: pending/accepted/rejected, `decide`, `decideRest`, `isComplete`, `accepted`, `blockAtLine`, `lineRange`, `MAX_THREAD_BLOCKS` = 100) and `src/diff/block-comments.js` (comment controller `claude-local.blockReview`: one thread per block on the proposed side, label `בלוק k/n · ממתין|אושר|נדחה`, trusted links אישור/דחייה). `package.json`: commands acceptAll / rejectAll (editor title, navigation) and cancel (title overflow), acceptAtCursor / rejectAtCursor (command palette), acceptThread / rejectThread (thread title), all gated on `claude-local:blockReviewActive`.
- **Changed:** `src/diff/block-review.js` rewritten with the same `review()` / `cancel(key)` / `dispose()` contract. Blocks start pending and the decision is sent automatically when the last is decided; accept-all / reject-all decide the rest and send; the review tab closes after sending; closing it by hand (not moving it to another group) or cancelling leaves the card open (before: the promise hung); a cancel while the diff is still opening ends the review. Above 100 blocks: no threads, one Hebrew info message. CodeLens (only with `diffEditor.codeLens` on) is now accept-remaining / reject-remaining / cancel plus state, accept and reject per block.
- **Removed:** the QuickPick fallback (`pickBlocks`), the `diffEditor.codeLens` check, the `blockReview.toggle` / `finish` commands, and the "all accepted by default plus explicit send" model.
- **Why:** user decisions of 2026-11-17 (R-1) and 2026-11-24 (limit 100, pending plus automatic send); `DECISIONS.md` 2026-11-24, `PLAN.md` section 11. Closes section 6 item 14.
- **Deviation / build-time choices:** a cancel button was added after all (auto-send removed the old cancel lens). Labels and info messages were not chosen by the user. A stale comment in `src/panels/conversation.js` (`reviewBlocks`, "CodeLens toggles") was reworded; comment only.
- **Verified:** unit tests 374/374 (`test/block-state.test.js`, `test/block-review.test.js` new); verify-agent GO twice. **Not run in real VS Code or the real CLI** (`spec.md` "Verification status").

### Context window per model, L-1, telemetry off
- **Context window per model:** the window is the model's real `context_length` from Ollama `/api/ps` (read at conversation open, before a model switch, after each result), else the last value seen for it, else 64,000; every CLI spawn gets it as `CLAUDE_CODE_MAX_CONTEXT_TOKENS` (+ `CLAUDE_CODE_DISABLE_1M_CONTEXT=1`) and the usage gauge shows the same number; an explicit user value (not 64000) still wins for the CLI; Hebrew notices when they differ. Dropped: the per-model setting and the gateway's `max_input_tokens` (8,192 for `qwen3.8:27b`, not real; user decision in the feature session).
- **L-1:** "טעון עד HH:MM" / "טעון קבוע" / "לא טעון" next to the gauge from the same response; no keep-warm request.
- **Telemetry:** `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1` on every CLI process unless set in `environmentVariables` (unverified on 2.1.246).
- **Verified:** tests 316 -> 345; fake CLI and fake Ollama only. **Not run in real VS Code or the real CLI.**

## 2026-11-23 (M-1: editor diagnostics back to the model; compaction and replay-log bugs)
- **Added (M-1 a):** the ninth navigation tool `getDiagnostics(file, minSeverity?)` (`src/mcp/nav-tools.js`, pure `shapeDiagnostics`; `src/mcp/nav-vscode.js` supplies `vscode.languages.getDiagnostics`). One line per problem `line:col severity: message`, default `warning` and up, 50 items / 2,000 chars, "no access" outside the workspace, "no problems found" when empty. The server-wide allow-list `mcp__claude-local-nav` already covers it. `nav-results.js` lists it in `NO_LOCATIONS` (its lines would otherwise build a bogus navigation card).
- **Added (M-1 b):** `src/tagging/diagnostics.js` (pure tracker + English `<ide_diagnostics>` block) and `diagnostics-vscode.js`. The baseline is read at the final `Edit`/`MultiEdit`/`Write` tool event (before the tool runs), the edit counts only on a non-error tool result, a bounded settle wait (1.5 s) follows, and the next real send carries only the NEW errors and warnings of the edited files, once. Wiring in `conversation.js`, `file-chip.js` (`applyToSend`, `contextLost`, `settleBeforeSend`) and `content.js` (`isInjectedText`). Why: the user approved `M-1` (`PLAN.md` section 11); text block with the next message, not a hook (the hook answer format is not settled).
- **Fixed:** `lastContextSent` is now also reset on `status: compacting` and on a typed `/compact`, so the file and selection context is resent after a compaction (before, only `/clear` reset it). `src/panels/replay-log.js` is size-capped (2,000 items / 2,000,000 chars, oldest non-live items dropped, index maps rebuilt; no Hebrew marker; the up-arrow history also loses messages older than the cap).
- **Decided at build time, not by the user:** the cap and diagnostics values (MAX_ITEMS 20, MAX_CHARS 1500, message cut 300, settle 1.5 s); only `Edit`/`MultiEdit`/`Write` count; `/clear` drops pending diagnostics while a compaction keeps them; a relative `file_path` resolves against the extension host cwd.
- **Verify fixes (first verify run NO-GO, second GO):** `getDiagnostics` added to `NO_LOCATIONS`; `dev/nav-check/runner.js` tool count 8 to 9 (no new check added, not re-run); a Stop during the settle wait sends nothing.
- **Verified:** 316/316 unit tests. **Not verified:** real VS Code and the real CLI (list in `spec.md` "Verification status": baseline timing in auto/bypass, `onDidChangeDiagnostics` for files not open, real diagnostic shapes, the CLI accepting the block, `compacting` emission, the ninth tool in real VS Code). The same-turn hook upgrade is pending. Minor: `hasPending` in `diagnostics.js` is only used by a test.

## 2026-11-17 (control-request probe written, not yet run on the work machine)
- **Added:** `dev/probe5-standalone.js` (+ `dev/probe5-standalone.txt`, BOM/CRLF delivery copy) and the Hebrew steps `dev/check-control-requests.txt`. Sends each control request from `PLAN.md` section 11 once to the CLI and records supported / unsupported / error and the answer shape (keys and types only); separately tests `initialize.hooks` → `hook_callback` (and whether `additionalContext` reaches the model), an `sdk` MCP server over `mcp_message` declared two ways (`--mcp-config` with `"type":"sdk"`, and `initialize.sdkMcpServers` as the 2.1.322 bundle does), and `appendSystemPrompt` with a nonce. Four model turns at most. Why: the user approved the probe (`PLAN.md` section 11); its results decide `/btw` with the main conversation, plan text without `ExitPlanMode`, same-turn diagnostics through hooks (`M-1` b), the in-process navigation server and the CLI upgrade.
- **Shapes read from the official bundle** `anthropic.claude-code` 2.1.322 `extension.js`: initialize carries `hooks: {Event: [{matcher, hookCallbackIds, timeout}]}` and `sdkMcpServers: [names]`; the CLI asks back with `hook_callback {callback_id, input, tool_use_id}` and `mcp_message {server_name, message}` (answer `{mcp_response}`); `side_question {question, history?}`; `background_tasks {tool_use_id}` answers `backgrounded`; `get_task_output {task_id}` answers `output, total_bytes, truncated`. Not determined: the hook answer format accepted by 2.1.246 (the probe assumes `hookSpecificOutput.additionalContext`) and whether 2.1.246 accepts `"type":"sdk"` inside `--mcp-config` (variant A tests exactly that).
- **Verified:** runs to the end against `dev/fake-claude.js` (every request "error: unknown ...", no hook/MCP traffic, as expected from the fake); the TXT copy passes `node --check`. Not run against the real CLI. No code under `src/` or `webview/` changed.

## 2026-11-17 (probe5 results from the work machine)
- **Checked (user, work machine, CLI 2.1.246, `qwen3.8:27b`):** `dev/probe5-standalone.js`. Supported: `side_question`, `get_plan`, `background_tasks`, `get_settings`, `apply_flag_settings`, hooks with `hook_callback`, SDK MCP servers with `mcp_message`, `appendSystemPrompt`. Unsupported: `get_task_output`, `export_conversation`, `get_skills_dialog`, `list_permission_rules`, `get_memory_dialog`, `get_hooks_listing`. Shapes recorded as `DEPENDENCIES.md` row 45.
- **Corrects:** the 2026-11-08 finding that the CLI has no request to move a tool to the background (the right name is `background_tasks`; row 35 tried others).
- **Open:** the hook answer's `additionalContext` did not reach the model's reply; a `tools/call` through the SDK MCP server and `background_tasks` on a real running tool are not seen.
- **Decided by the user:** no CLI upgrade now; stay on 2.1.246 (`PLAN.md` section 11).
- **Not changed:** code. Docs: `DEPENDENCIES.md` (row 45), `PLAN.md` section 11, `PRODUCT_PROPOSAL.md` section 4.0, `AGENT_CONTEXT.md`.

## 2026-11-17 (product proposal: comparison with the official extension 2.1.322, eight user decisions)
- **Added:** `PRODUCT_PROPOSAL.md` (Hebrew research document for the user). Compared `develop` (fd51d8b) with the installed `anthropic.claude-code` 2.1.322 (its `package.json`, strings in its `extension.js`) and the official VS Code documentation page. Main findings: the current official extension needs VS Code 1.94 (the work machine has 1.91.1); its bundle carries control requests this extension does not send (`side_question`, `get_plan`, `background_tasks`, `get_task_output`, hooks and `sdk` MCP servers through `initialize`, and others), **none verified on CLI 2.1.246**; the largest gap is editor diagnostics fed back to the model. About 45 proposals with ids.
- **Decided by the user (eight questions, one at a time):** `PLAN.md` section 11. Why: the user asked for a comparison and a product proposal, then chose to settle the open decisions.
- **Absorbed:** the 2026-11-10 review (`REVIEW.md`, branch `ccr-60bce727-nx590z`) as appendix A of the proposal; the branch is left on GitHub, unmerged (user decision).
- **Re-read in the code:** the two bugs that review reported are still present (`AGENT_CONTEXT.md`).
- **Not changed:** code, tests. Docs updated: `PLAN.md` (section 11, section 6 item 14), `FUTURE_FEATURES.md` (section 5, 4.2e, 4.3e), `AGENT_CONTEXT.md`, `PROJECT_MAP.md`. Tests not run (docs only).

## 2026-11-09 (user check on the work machine: editor context, context window, model switch)
- **Checked (user, work machine, CLI 2.1.246, VS Code, `qwen3.8:27b`):**
  - English editor context in real use: the model understood the opened file. The user's bubble shows only the typed text. The context is sent once per change: about 1,300 characters for the first message, 80 for the next unchanged one (the `>> user (N chars)` log line). The `<ide_opened_file>` block showed up once inside a model reply (most likely the model echoing it) and never again. The display filter of commit df3c0ae is not installed there yet.
  - Context window: `/api/ps` shows `qwen3.8:27b` with `context_length` 64000, which matches `CLAUDE_CODE_MAX_CONTEXT_TOKENS=64000` (`dev/must-check.txt` section 6.2).
  - Model switch to `qwen2.5-coder:7b` works (restart with `--resume`, reply received).
- **Bug found:** after the switch the process still has `CLAUDE_CODE_MAX_CONTEXT_TOKENS=64000`, but `qwen2.5-coder:7b` has a real window of 32,768 (`/api/ps`; the usage card showed 32,768). The CLI compacts at about 31,000 (64,000 minus the 33,000 autocompact buffer), so it works by a margin of about 1,700 tokens, by luck. Recorded as `DEPENDENCIES.md` row 44 and `PLAN.md` section 6 item 2 (triggered; the per-model window proposal is pending the user, not decided).
- **Usage card:** the autocompact buffer is 33,000 of 64,000 tokens (51.6%), so about 31,000 are left for the conversation. Idea recorded: `FUTURE_FEATURES.md` 4.1g (unverified). The stray "null" row and the missing MCP row are fixed in 5213221 (entry below), not installed there yet.
- **Not changed:** code. Docs updated: `spec.md` "Verification status", `PLAN.md` section 6, `DEPENDENCIES.md` (row 44, section 5), `AGENT_CONTEXT.md`, `FUTURE_FEATURES.md` (4.1g), `dev/must-check.txt` (section 6 marked, section 7 marked done, summary table).

## 2026-11-09 (usage card: stray "null" and MCP tokens)
- **Fixed:** the usage card showed a literal "null" under the rows (`replaceChildren(null)` stringifies it; the card now filters empty parts); nameless categories are skipped; MCP/system tools tokens are taken from the per-tool lists (`mcpTools`, `systemTools`) when the CLI omits the category, with per-server detail rows. Not verified against the real CLI response.

## 2026-11-09 (plan-approval check: ExitPlanMode does not arrive)
- **Checked (user, work machine, CLI 2.1.246, VS Code, `qwen3.8:27b`):** in plan mode the model wrote the plan as plain assistant text and asked its questions in text. It called neither `ExitPlanMode` nor `AskUserQuestion`; the log has no "ExitPlanMode"; `/plan open` answered "no plan yet".
- **Decided:** the ExitPlanMode-based plan-approval buttons are dropped (the user's rule of 2026-11-08). New proposal pending the user, not decided: an "approve and implement" button after a plan-mode turn, and `/plan open` falling back to the last plan-mode message (`FUTURE_FEATURES.md` 4.3g).
- **Docs:** `PLAN.md` sections 2, 6 and 9, `DEPENDENCIES.md` row 43, `spec.md` "Verification status", `DECISIONS.md` (2026-11-09 entry), `AGENT_CONTEXT.md`, `FUTURE_FEATURES.md`, `dev/must-check.txt` section 3 (marked done).
- **Code:** not changed. The buttons still exist in the code until their removal is decided.
- **Verified:** no tests run (docs only).
## 2026-11-09 (editor-context blocks never shown in the thread)
- **Fixed:** `<ide_opened_file>` / `<ide_selection>` text could appear as the first item of Claude's turn. `src/panels/event-translator.js` drops injected text from assistant text blocks (replayed user text blocks were already dropped; only tool results show), and `src/panels/replay-log.js` never keeps such text, so a restored view is clean. Tests added in `event-translator.test.js` and `replay-log.test.js`.

## 2026-11-09 (IDE server removed, user decision)
- **Removed:** `src/ide/` (ws-frames, ws-server, ide-rpc, ide-lock, ide-service, ide-vscode, index), its wiring (`src/panels/index.js` registration, `startProcess` env and 30 s notice, `services.ide`), the settings `claudeLocal.ideServer` / `ideServerVerboseLog` (`package.json`, `src/util/settings.js`), the log tag `ide`, `editorTracker.editor()` (used only by it), `test/ws-frames.test.js`, `test/ide-server.test.js`, `dev/check-ide-server.txt`. The editor-context helpers were not used elsewhere, so nothing moved. No lock-file migration (the server deleted its own lock on dispose).
- **Why:** CLI 2.1.246 never connected to it; editor context goes as text blocks; `openDiff` was redundant. `DECISIONS.md` 2026-11-09, `PLAN.md` section 7.
- **Docs:** `spec.md`, `PLAN.md`, `PROJECT_MAP.md`, `AGENT_CONTEXT.md`, `DEPENDENCIES.md` updated; `dev/must-check.txt` section 2, `dev/open-checks.txt` item 2 and `dev/check-all.txt` 8.4 marked cancelled/removed.
- **Verified:** 286/286 unit tests (302 before; the 16 removed tests were `ws-frames` 8 and `ide-server` 8). `node --check` on the changed files. Not run in real VS Code.

## 2026-11-09 (everything sent to the model is English; official context format; IDE-server findings)
- **New standing rule (user):** every text the extension itself sends to the CLI/model is English; only the user's own typed text may be in another language; the UI stays Hebrew. Reasons: the local model follows English better, Hebrew costs 2-3x tokens, it matches the official extension. Reverses package K's Hebrew `[הקשר מהעורך]` line (`DECISIONS.md` 2026-11-09; `PLAN.md` section 10 annotated).
- **Built:** the editor context uses the official extension's format as separate text blocks before the user's text (`<ide_opened_file>`, `<ide_selection>`; `spec.md` "File tagging"). `src/tagging/chips.js` `withContext` returns `{text, context, last}`; `src/tagging/file-chip.js` `applyToSend` returns `{text, context}`; `src/cli/process.js` `sendUserText(text, images, context)` writes images, context, user text; `src/cli/content.js` `isInjectedText` hides the `ide_*` blocks and `stripLegacyContext` cleans the old Hebrew prefix from old transcripts (bubbles, history titles, rewind); `src/checkpoints/checkpoints.js` uses `userTextFromEntry`. English defaults: deny `The user denied this request.`, all blocks rejected `The user rejected every block of this change.`, image-only `See the attached image.` (the webview sends empty text; the bubble shows `[תמונות: N]`). New `test/model-english.test.js`.
- **Residual (low):** an image-only first message does not set the session title; a send that fails before reaching the model still marks the context as sent (unchanged); the source-level guard covers only the builders, so a new Hebrew literal on a model-bound path would not fail a test.
- **IDE-server findings from the work machine** (`DEPENDENCIES.md` rows 41-42): CLI 2.1.246 never connected to our server in `-p` mode; the official extension uses an in-process SDK MCP server and plain text context blocks. **`openDiff` closed by the user 2026-11-09 as redundant (not built; `DECISIONS.md` same date). Proposed, pending the user:** keep the IDE server off (maybe remove it later), and consider post-edit diagnostics feedback via SDK hooks (`FUTURE_FEATURES.md` 4.2e/4.3e).
- **Verified:** verify-agent GO, 302/302 unit tests, no fixes needed. Not seen in real VS Code.

## 2026-11-09 (user check in real VS Code)
- The user confirmed in real VS Code: the open button works; the changes card appears and a file click opens the diff view; the `/` and `@` menus work mid-sentence. Navigation cards and the `/clear` reset not yet checked (`spec.md` Verification status).
