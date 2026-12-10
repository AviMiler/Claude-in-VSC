# Project map

One line per file; hand-maintained (no `graphify-out/graph.json`): update when files are added, removed or renamed.

## Root
- `extension.js` — entry: builds logger, settings, registry; sets the secondary-sidebar context key; calls `panels.register`.
- `package.json` — manifest: 10 commands (`claude-local.open` = the single entry point), keybindings (Ctrl+Alt+C open, Ctrl+Alt+E focus toggle, Alt+K, Ctrl+Shift+T, opt-in Ctrl+N), editor/title button, 2 view containers (secondary sidebar + activity-bar fallback) + 2 views, settings.
- `.vscodeignore` — keeps dev/, test/, .claude/ out of the package.
- `AGENT_CONTEXT.md` — session brief: what to read, models, limits, constraints, current state, working agreements.
- `spec.md` — what the extension does today (as built) + verification status.
- `DECISIONS.md` — decisions with alternatives and reasons.
- `ARCHITECTURE.md` — structure and boundaries.
- `DEPENDENCIES.md` — vendored libraries and measured findings about the CLI, gateway/Ollama, VS Code.
- `PLAN.md` — the roadmap: feature decisions with reasons, settings provenance, build order (packages A-K), open points, code-navigation design.
- `FUTURE_FEATURES.md` — undecided ideas; once approved they move into `PLAN.md`.
- `PRODUCT_PROPOSAL.md` — Hebrew research document for the user (2026-11-17): comparison with the official extension 2.1.322, unused CLI control requests, feature proposals with ids (L/M/P/R/Q/X/A), proposed order, open decisions. Nothing in it is decided.
- `FIXES.md` — open items of the user-reported fix list.
- `git-instructions.md` — git workflow. `CHANGELOG.md` — what changed and why, newest first. `SETUP.md` — install and settings for the user's machine (Hebrew).

## src/cli/ — the CLI process
- `args.js` — builds the stream-json argument list (`--resume`, `--model`, bypass flag).
- `spawn.js` — resolves the executable on PATH x PATHEXT; `.cmd`/`.bat` via `cmd.exe /d /s /c`.
- `env.js` — merges `process.env`, `claudeLocal.environmentVariables` and the entrypoint variable (shared by chat and terminal); applies `CLI_ENV_DEFAULTS` (`CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`) under `environmentVariables`.
- `terminal.js` — Open in Terminal: runs the CLI interactively in a VS Code terminal.
- `process.js` — `CliProcess`: NDJSON over stdio, control protocol (`send`/`request`/`respond`/`respondError`/`interrupt`/`kill`), kill fallback; `sendUserText(text, images, context)` writes image blocks, context blocks, then the user text.
- `content.js` — helpers for message content blocks (shared by live stream and transcripts); `isInjectedText` hides the `ide_*` context blocks (incl. `ide_diagnostics`), `stripLegacyContext` removes the old Hebrew `[הקשר מהעורך]` prefix from old transcripts (bubbles, history titles, rewind).
- `btw.js` — the one-shot `/btw` process: `runBtw` (`claude -p --output-format json --tools "" --no-session-persistence`, question on stdin, 20 min timeout), `buildBtwPrompt` (earlier side turns in the stdin text, 24,000 chars), `btwCwd` (neutral temp folder `claude-local-btw`). Test: `test/btw.test.js`.

## src/panels/ — host side of the chat
- `places.js` — THE placement rule: `places.main()` reveals/focuses the `preferredLocation` place (sidebar view by default, or ONE editor tab; never duplicated).
- `conversation-host.js` — `ConversationHost`: hosts several conversations in one place, one attached to the webview; routes the drawer messages (ready, newConversation, switch/close/renameConversation, openSession, listConversations, viewFocus); sends a hidden conversation's queue; `[session]` logs.
- `replay-log.js` — pure: records what a hidden conversation would show (deltas folded per block, snapshots, agent cards) and builds the `restore` message; size cap since 2026-11-23 (2,000 items / 2,000,000 chars, oldest non-live items dropped, index maps rebuilt); activity rows are capped items, `toolProgress`/`toolInput` fold into the tool item.
- `conversation.js` — one CLI process: permissions, mode/model, stop; `attach`/`detach`/`restoreMessage`; records into the replay log and paints only while attached; unread when a turn ends unseen; holds the new-diagnostics tracker (`observe(events)`, `contextLost` on `status: compacting`, `send` awaits `settleBeforeSend`, `deliver` sends nothing if stopped meanwhile).
- `message-router.js` — webview message `type` to `Conversation` method; logs throwing or rejecting handlers. Test: `test/message-router.test.js`.
- `resolve-path.js` — resolves a relative navigation/tool path against the workspace folders, then the cwd (for the open button and nav card rows).
- `mentions.js` — file/folder listing (`git ls-files` or walk) and ranking for `@` completion (pure apart from `git`).
- `editor-context.js` — the editor tracker and autosave helpers (package F); the chips and `withContext` moved to `src/tagging/` (package K); re-exports `linesMention` for Alt+K. (`work-file.js`, the source button, was deleted by package K.)
- `output-style.js` — M-4 `/output-style`: `parseStyles`, `styleLabel`, `menuDescription`, `currentStyle`, `postStyleInfo`, `applyStyle` (restart with `outputStyle` in `--settings` + `--resume`), `runOutputStyle` (QuickPick). Test: `test/output-style.test.js`.
- `plan-doc.js` — read-only virtual Markdown document for the plan (`claude-local-plan:` scheme).
- `event-translator.js` — CLI stream lines to UI events (pure); since 2026-12-10 also `activity` rows, `toolProgress`, `toolInput`, result `subtype`/`numTurns`/`permissionDenials`, a generic row for unknown lines, `opts.onError` for a line it throws on.
- `activity-events.js` — pure: builds the `activity` events per variant (session, compact, hook, retry, local, notice, rateLimit, auth, toolSummary, promptSuggestion, conversationReset, synthetic user text, generic, error); 20,000-char cap. `system-activity-rows.js` — pure: dedicated rows for the rarer `system` subtypes (informational, permission_denied, notification, model refusal, plugin_install, files_persisted, memory_recall, ...). `activity-helpers.js` — pure: shared helpers moved out of `activity-events.js`. `partial-json.js` — pure: best-effort parse of streamed `input_json_delta` (drops a cut-off trailing number; test `test/partial-json.test.js`).
- `webview-html.js` — builds the webview HTML with CSP, nonce and resource URIs.
- `panel-registry.js` — in-memory closed list (max 10) for any place, open states, change listener.
- `session-model.js` — pure: `conversationStatus`, `conversationRow`, `hiddenAttention`, `decorateTitle`, `pushClosed`.
- `chat-panel.js` — the editor-tab host (`claudeLocalPanel`); tab title marker for hidden conversations.
- `btw-panel.js` — the `/btw` side panel (`claudeLocalBtw`, singleton, `ViewColumn.Beside`, created lazily as `services.btwPanel`); vscode glue only, closing it drops the side history.
- `btw-session.js` — pure: the side conversation (in-memory history, one question in flight, cancel, clear) over `runBtw`/`buildBtwPrompt` from `src/cli/btw.js`. Test: `test/btw-session.test.js`.
- `sidebar-view.js` — the sidebar/activity-bar host; the `ConversationHost` outlives the `WebviewView`; `view.badge` = hidden waiting + unread, description = title.
- `commands.js` — `claude-local.*` commands (`open` follows `preferredLocation` / `useTerminal`; `newConversation`, `terminal.open`, `focusToggle` via `viewFocus`, `keyboardShortcuts`, `reopenClosed`, `continueLast`, logs); sets the `claude-local:hasClosed` context key.
- `model-switch.js` — `ModelSwitcher`: model list post, `switchTo` (kill + restart with `--model` + `--resume`), `stopAndSwitch` (modal Hebrew warning), "does not support tools" revert.
- `context-meter.js` — usage gauge host side: `get_context_usage` after initialize (also after a model switch) and each result; `readWindow`, `launchWindowFor`, `gaugeWindow`, notices; gauge max = real `/api/ps` window (`src/models/ollama.js`), else last seen, else launch window; posts `context` with `source`, `ollama` (loaded state), `categories`, `memoryFiles`, `mcpServers`.
- `error-card.js` — builds the Hebrew CLI-failure card (connection checklist, `.cmd`/`.bat` warning).
- `settings-actions.js` — opens `settings.json` or a given setting from the card buttons.
- `display-settings.js` — pure: `readDisplay` / `sanitizeVerbs`, the display and accessibility settings sent to the webview (incl. `showAllActivity`).
- `status-bar.js` — the "✻ Claude" item.
- `index.js` — `register` for the panels feature.

## src/mcp/ — MCP management (host side)
- `mcp-args.js` — builds and validates `claude mcp add/remove` arguments (refuses shell metacharacters).
- `mcp-model.js` — normalizes the `mcp_status` response into a server list (defensive parsing).
- `mcp-cli.js` — runs `claude mcp add/remove` via `runClaude` with the resolved `claudePath` and merged environment.
- `mcp-handler.js` — handles the webview `mcp` message (status, reconnect, toggle, add, remove).
- `nav-server.js` — code-navigation MCP server: HTTP on 127.0.0.1, Bearer token, hand-written JSON-RPC.
- `nav-config.js` — inline `--mcp-config` JSON and allowed-tool name for `claude-local-nav`.
- `nav-tools.js` — the nine tools (`documentSymbols`, `readSymbol`, `findReferences`, `goToDefinition`, `findImporters`, `workspaceSymbols`, `hover`, `callHierarchy`, and since 2026-11-23 `getDiagnostics` with the pure `shapeDiagnostics(diags, minSeverity)`): position finding, language-server wait, file loading, verification of missed uses, caps, workspace path limit; no `vscode` import.
- `nav-guidance.js` — M-3: `NAV_GUIDANCE` (the English lines for the model) and `initializePayload(navStarted, enabled)` → `{appendSystemPrompt}` or `{}`; used lazily by the `initialize` request in `conversation.js` (`CliProcess.request()` takes a function payload).
- `nav-vscode.js` — the only file that requires `vscode`; supplies the dependencies to `createNavTools` (providers, `getDiagnostics(uri)` from `vscode.languages.getDiagnostics`, bounded workspace text search that marks a cut result).

## src/uri/ — URI handler
- `index.js` — registers the handler for `vscode://local.claude-local/open`: modal confirm, prefill, open through `places.main()`.
- `uri-parse.js` — pure: parses and validates `prompt` (max 8000) and `session`.

## src/models/ — model gateway (package D)
- `gateway.js` — `resolveGatewayUrl`, `fetchModels` (`/v1/models` + `/v1/model/info`, 5 s, in memory).
- `ollama.js` — `resolveOllamaUrl` (`claudeLocal.ollamaUrl`; empty or `off` = no read), `windowFromPs`, `fetchPs`, `loadState`, `readOllama`, `ollamaModelName` and the in-memory window cache (key = Ollama base + normalized model); `GET /api/ps`, 2 s, in memory; approved by the user, `DECISIONS.md` 2026-11-08.
- `filter.js` (pure) — hides `output_config.format` models and `modelDenylist`; `isNoToolsError`.
- `launch.js` (pure) — `launchSettings`: the `--settings` env (model aliases for a picked model; the window + `CLAUDE_CODE_DISABLE_1M_CONTEXT`); `contextWindow`. `FALLBACK_WINDOW` 64000, `explicitWindowFromInspect`, `pickLaunchWindow` (explicit|cached|fallback); `launchSettings({model, window, outputStyle})` (M-4: top-level `outputStyle` only when a non-empty string) always sets the window + `CLAUDE_CODE_DISABLE_1M_CONTEXT`.
## src/background/ — background task map
- `task-map.js` — pure map from `task_started` / `background_tasks_changed` / `task_updated` / `task_notification`. Test: `test/task-map.test.js`. UI: `webview/chat/tasks-bar.js` (`#bg-tasks` bar with stop).

## src/tasks/ — Claude's task list
- `claude-tasks.js` — pure: `TaskCreate`/`TaskUpdate`/`TaskList` results to a task list. Test: `test/claude-tasks.test.js`. UI: `webview/chat/tasks.js` (collapsible checklist).

## src/agents/ — agent cards
- `agent-map.js` — pure: raw CLI lines (`Agent`/`Task` tool_use and result, inner lines by `parent_tool_use_id`, `task_started`/`task_progress`/`task_updated`/`task_notification`) to cards. Test: `test/agent-map.test.js`.
- `agent-cards.js` — host: feeds lines to the map, posts `agentCards`, `[agents]` logs. UI: `webview/chat/agent-cards.js` + `agent-cards.css`.

## src/loop/ — /loop indicator
- `loop-jobs.js` — pure: `CronCreate`/`CronList`/`CronDelete` to jobs; `stopPrompt`. `self-turn.js` — pure: detects a top-level `message_start`/`assistant` while not busy. `loop-host.js` — `trackLoop`/`resetLoop`/`stopLoop` (ignores late lines 10 s after a forced stop). Test: `test/loop.test.js`. UI: `webview/chat/loop-bar.js` (`#loop-jobs`), `cron-next.js` (pure next-run).

## src/checkpoints/ — rewind code and fork
- `checkpoints.js` — pure: `CHECKPOINT_ENV`, `checkpointArgs({fork})`, `checkpointFrom`/`addCheckpoint` from replayed user lines, `filesChangedCount`. Test: `test/checkpoints.test.js`.
- `rewind-menu.js` — Esc Esc QuickPick of this process's prompts, then rewind code (dry run, confirm, real) or fork.

## src/diff/ — shared diff view and `/diff`
- `edit-log.js` — pure log of final Edit/MultiEdit/Write tool events (`listFiles`, `fileDiff`).
- `diff-view.js` — `createDiffView().show(...)`: read-only virtual documents (`claude-local-diff:`) and `vscode.diff`; returns both URIs; `show({editable})` puts the in-memory `claude-local-edit:` document on the right (used by the per-block review; `/diff` stays read-only) (R-2).
- `edit-doc.js` — in-memory `FileSystemProvider` for scheme `claude-local-edit` (the editable proposal; nothing on disk) (R-2).
- `user-edit.js` — pure: `normalizeText`, `isEdited`, `minimalEdit`, `userVersionDecision` (turns the user's edited text into allow / `updatedInput` / deny) (R-2).
- `blocks.js` — pure line diff for per-block approval: `diffBlocks`, `applyBlocks`, `reviewTexts` (Edit/Write), `decision` (allow / partial `updatedInput` / deny) (package F).
- `block-review.js` — `createBlockReview(diffView).review(...)`: per-block approval on the diff view (state, comment threads, title and cursor commands, CodeLens for `diffEditor.codeLens` users); `cancel(requestId)`, `dispose()` (package F, rewritten by R-1); R-2 adds the edited mode (threads hidden, "אשר את הגרסה שלי" / `claude-local.blockReview.acceptMine`, quiet save, disk re-read before sending).
- `block-state.js` — pure per-block state: pending/accepted/rejected, `decide`, `decideRest`, `isComplete`, `accepted()`, `blockAtLine(side, line)`, `lineRange(k)`, `MAX_THREAD_BLOCKS` = 100, `shouldShowThreads` (R-1).
- `block-comments.js` — comment controller `claude-local.blockReview`: one thread per block on the proposed side, state labels, thread-title actions (R-1).
- `diff-command.js` — `/diff` QuickPick to diff; exports the shared `showFileDiff` (also used by the changes card).
- `change-stats.js` — pure: added/removed line counts per file from the edit log (LCS line diff per fragment, prefix/suffix trim, fallback above 2000x2000 cells; `Write` vs the last known content, else all added).
- `changes-card.js` — pure: builds `{type:'changesCard', files:[{path, rel, added, removed}]}` from the edit log.

## src/tagging/ — file tagging: file chip and lines chip (package K)
- `chips.js` — pure: `view()`, `withContext()` (the single function that produces the editor context; returns `{text, context, last}`, the context being English `<ide_opened_file>` / `<ide_selection>` blocks), `linesMention`, `mentionedKeys`, `pathKey`.
- `recent-files.js` — pure: the shared 5-item in-memory recent list and the `@`-menu recent rows.
- `file-chip.js` — vscode glue: per-conversation chip state, actions (auto, pick, recent, remove, removeLines, ack), `applyToSend` (returns `{text, context}`; adds the diagnostics block last; `/clear` and `/compact` reset `lastContextSent`), `contextLost(conv)` (compaction), `settleBeforeSend(conv, text, hidden)`, `autosaveFilter`, `isOutside`.
- `diagnostics.js` — New diagnostics after Claude's edits (M-1 part b, `PLAN.md` section 11): the pure tracker and the English `<ide_diagnostics>` block sent with the user's next message. Test: `test/diagnostics-tracker.test.js`.
- `diagnostics-vscode.js` — The VS Code side of the new-diagnostics block: reads a workspace file's errors and warnings and waits briefly for the language server to refresh them (the only `require('vscode')` of the feature; returns null without the API).

## src/history/ — read-only transcripts
- `transcripts.js` — `listSessions`, `readSession`, `sessionTitle` for `~/.claude/projects/...`.
- `transcript-events.js` — transcript entries to the same UI events as live.

## src/util/
- `workspace.js` (`workspaceCwd`: first folder or home), `logger.js` (OutputChannel + ring buffer, tagged API, copy), `log-tags.js` (fixed feature tags), `log-buffer.js` (pure: redact, line format, level filter, ring buffer), `settings.js` (`claudeLocal.*` + change events; `explicitWindow` from `inspect('environmentVariables')`), `paths.js` (CLI dirs, `encodeCwd`), `nonce.js`, `vscode-version.js` (secondary sidebar >= 1.106), `build-info.js` (pure `readBuildId(root, readFile)`: the commit id from the packaged `build-info.json`, else `dev`; never throws; used for the log's first line, A-4).

## webview/chat/ — plain scripts loaded by `index.html`
- `index.html` shell. Styles by topic: `chat.css` (tokens, header, thread), `composer.css`, `drawer.css`, `cards.css`, `mcp.css`, `a11y.css` (focus view, reduced motion, daltonized palette, sr-only), `highlight-theme.css`, `agent-cards.css`.
- Scripts: `util.js`; `math-logic.js` (pure, UMD: `$..$` / `\(..\)` / `$$..$$` / `\[..\]` outside code, placeholders; test `test/math-logic.test.js`); `markdown.js` (marked + highlight.js + KaTeX); `tools.js` (tool rows); `thread.js` (messages, streaming); `cards.js` (permission/plan/question cards; permission = numbered options); `menu.js` (shared list menu, `place()` clamps inside the composer); `slash-menu.js` (grouped `/` commands); `prompt-logic.js` (pure: command grouping, queue, history, image check); `mention-menu.js` (`@` files/folders); `keys.js` (parses and matches the `keybindings.*` specs); `composer.js` ("+" menu, "/" button, model pill incl. "stop and switch", mode, `uiState`/`restore`); `usage-gauge.js` + `usage-gauge-logic.js` (pure, UMD, tested: ring gauge and its context-breakdown card; display only); `drawer.js` + `drawer-logic.js` (pure, UMD, tested: the conversation drawer); `restore.js` (redraw after a switch in one pass); `mcp-dialog.js`; `error-card.js` (CLI-failure card); `display-logic.js` (pure: spinner verb, time format, speaker label, heading text); `display.js` (display settings as body attributes, speaker headings); `a11y.js` (screen-reader announcer); `app.js` (wiring, host messages: `restore`, `conversations`, `conversationStates`, `title`, ...).
- B2: `agent-cards.js` + `.css` (cards after the tool row; `thread.js` `CL.thread.toolNode(id)`), `loop-bar.js` (`/loop` bar), `cron-next.js` (pure, UMD), `tasks-bar.js`, `tasks.js`; `app.js` also handles `agentCards`, `loopJobs`, `selfTurn`.
- `activity.js` + `activity.css` — collapsed `<details>` rows for `activity` events and the "פרטי התור" row; elements are `.act-only` (hidden by `body[data-no-activity]`; focus view hides `.tl-activity`). `tools.js` shows elapsed time and live tool input; `display-logic.js` has `elapsedText`, `resultDetails`.
- `file-chips.js` — the file chip and lines chip above the box, the click menu (via `CL.menu`), the "הוחזר למצב אוטומטי" mark (Claude orange), the empty-chip hints (package K).
- `nav-results.js` — `CL.navResults` parse/title/render: the Hebrew card per navigation tool result (up to 50 clickable rows, "ועוד N שלא מוצגים"; none for `readSymbol`/`hover`/`getDiagnostics`). `tools.js` `navSummary` and `thread.js` (head button + sibling `.tool-open` "פתיחה בעורך" button) feed the open button.
- `trigger-token.js` — pure: `CL.triggerToken.find(text, caret)`, the `/` and `@` token under the caret for mid-sentence menus (used by `composer.js`).
- `changes-card.js` + `changes-card.css` — the collapsible "שינויים בשיחה (N קבצים)" card above the composer; a click sends `openChangeDiff`.
- `webview/btw/` (`index.html`, `btw.css`, `btw.js`) — page of the `/btw` side panel (`btwHtml()` in `src/panels/webview-html.js` fills `{{btw}}`); reuses `chat/util.js`, `math-logic.js`, `markdown.js` and the vendor scripts. (`webview/chat/btw.js`, the in-thread card, was removed.)

## webview/vendor/
- `marked.umd.js`, `marked.LICENSE.md`, `highlight.min.js`, `powershell.min.js`, `highlight.LICENSE`, `katex/` (`katex.min.js`, `katex.min.css`, `fonts/*.woff2`, `LICENSE`) — see DEPENDENCIES.md. Test: `test/math-logic.test.js`.

## resources/
- `claude-mascot.svg` — the Claude Code mascot, full colour (editor-title button, tab icon).
- `claude-mascot-mono.svg` — the mascot in `currentColor` (view containers).

## dev/ — development only (not packaged)
- `README.md` — how to run the probes, the gateway probe, the fake CLI and the browser preview.
- `claude-code-vscode-guide-he.html` — Hebrew guide to the official extension's features (reference for `PLAN.md`).
- `open-checks.txt` — Hebrew: the single list of open user checks. `check-7.html` — interactive checklist for check 7 and the usage gauge (7.6). `check-all.txt` — the full Hebrew check pack (setup, unit tests, `/btw`, file tagging "בדיקה 8", model switch, everything built so far) with step-by-step instructions. `check-model-switch.txt` — Hebrew check of F-8/F-9 on the user's CLI (log lines, `/api/ps`). `must-check.txt` — the one detailed Hebrew step-by-step check file for the work machine (UTF-8 BOM, CRLF): prep, section 2 cancelled (IDE server removed), `ExitPlanMode`, check-all 7 and 8, navigation, usage gauge/model switch, and the 2026-11-09 features (section 7). Removed 2026-11-08 as superseded (`CHANGELOG.md`): `check-at-mention`, `check-btw*`, `check-cli`, `check-context-window`, `check-ide.txt/.ps1`, `check-mcp-tools`, `run-cli-checks`.
- `fake-claude.js` / `.cmd` — fake stream-json CLI (scenarios `tool`, `שאלה`, `slow`, `edit`, `background`, `tasks`, `agent`, `activity` (2026-12-10; result line carries `num_turns:1`), `loop` with `FAKE_CLAUDE_LOOP_MS`; `FAKE_CLAUDE_NO_TOOLS_MODEL`; `--settings` env over `FAKE_CLAUDE_USER_SETTINGS_ENV`; default model `fake-model[1m]` unless 1M is off; answers `get_context_usage`).
- `build-vsix.py` — hand packager (Python stdlib, no npm/vsce): git-tracked files minus `.vscodeignore` and repo docs into `dist/<name>-<version>.vsix` (`dist/` is gitignored); writes `extension/build-info.json` (`commit` short hash + `-dirty` when tracked files are modified, `built` UTC) into the zip only, never to disk (A-4).
- `manual-tests.html` — Hebrew manual test checklist.
- `preview-server.js`, `preview-host.js`, `preview-theme.css` — browser preview with a simulated host (several conversations, drawer, restore, MCP, bars; URL params `?conv=c2`, `?open=drawer|mcp|slash|attach|mode`, `?theme=light`).
- `probe-cli.js` — first CLI feasibility probe (needs the repo); `probe-standalone.js`, `probe2-standalone.js`, `probe3-standalone.js` — self-contained probes against the real CLI (checks `p1`-`p8`, `q1`-`q10`, `s1`-`s5`).
- `probe4-standalone.js` — self-contained probe: background tasks, Task tools, sub-agents, cron tools.
- `probe5-standalone.js` (+ `probe5-standalone.txt`, the BOM/CRLF delivery copy) — self-contained probe of the control requests found in the official 2.1.322 bundle against CLI 2.1.246 (`PLAN.md` section 11): supported / unsupported and the answer shape per request, `hooks` + `hook_callback`, an `sdk` MCP server (`--mcp-config` and `initialize.sdkMcpServers`), `appendSystemPrompt`. Hebrew steps: `check-control-requests.txt`.
- `probe-mcp-standalone.js`, `run-h-checks.ps1`, `email/` (`HOW-TO-RUN.txt`, `probe-mcp-standalone.txt`, `run-h-checks.txt` = e-mail copies) — the package H transport/token pre-check run on another machine (`PLAN.md` section 6 item 10).
- `gateway-probe/` — dev-only VS Code extension (`package.json`, `extension.js`, `probe.js`) that checks the extension host can reach the model gateway.
- `nav-check/` — dev-only check of the navigation tools in real VS Code through the real nav server over HTTP: `runner.js` (37 checks with hand-written expected answers for the original eight tools; the runner now expects 9 tools since 2026-11-23, no diagnostics check added, not re-run), `package.json` + `ext.js` (empty extension that loads it), `fixture/` (JS/React project with a same-named decoy module, multi-line, CommonJS, `import()`, side-effect and re-export imports, a commented import, a C# file), `outside.js` (path-limit check). Writes `nav-check-report.txt` (not committed).

## test/
- `model-english.test.js` — every extension-written model-bound text is English (context blocks, deny/reject, image-only placeholder); guards the builders only (now includes the `<ide_diagnostics>` block). Whole suite: 410 tests (2026-11-24, after M-3; earlier 403 after merging R-1 and the context window work). `nav-guidance.test.js` — M-3: payload cases, the named tools exist in `nav-tools.js`, and ordering (initialize written before the user line and `set_permission_mode` with nav on, nav off and the setting off).
- `tagging.test.js` — package K: the single mention function, dedupe, recent list, once-per-change (7 tests). `work-file.test.js` was deleted.
- `nav-results.test.js` (navigation card parse/title/render), `change-stats.test.js` (changes card counts), `trigger-token.test.js` (mid-sentence `/` and `@` tokens) — 2026-11-09.
- `blocks.test.js` — block diff, partial apply, Edit/Write review texts (LF-space matching, CLI line endings on CRLF files), the permission decision. `cli-edit.js` — test helper (not a test): simulates the CLI's Edit/Write on a file (CRLF to LF before matching, file's line endings written back), used by `blocks.test.js` and `user-edit.test.js` as the oracle.
- `block-state.test.js` — pending/decided state, decide-the-rest, cursor-to-block mapping, the 100-block limit. `block-review.test.js` — the review flow: automatic send, accept-all / reject-all, cancel, tab close/move, over 100 blocks (R-1), edited mode and quiet save (R-2). `user-edit.test.js`, `edit-doc.test.js`, `diff-view.test.js`, `conversation-block-review.test.js` — R-2 (minimal edit, FS provider, editable right side, the conversation's review wiring). Whole suite: 520 tests (2026-12-07).
- `build-info.test.js` — `readBuildId`: valid ids (with and without `-dirty`), missing/bad file, `dev` fallback, never throws. Whole suite: 564 tests (2026-12-09).
- `partial-json.test.js` — partial `input_json_delta` parsing. Activity rows (2026-12-10) also extended `event-translator`, `replay-log`, `display`, `conversation-host`, `usage-gauge` tests and `dev/preview-host.js` sample rows. Whole suite: 618 tests (612 pass; 5 pre-existing Windows path-separator failures on Linux, 1 skipped).
- `settings.test.js` — `explicitWindow` wiring (scope order, 64000 not explicit, no inspect).
- `editor-context.test.js` — Alt+K `@path#lines`, chips and removal, context once per change, tool file paths.
- `args.test.js`, `process.test.js`, `env.test.js`, `keys.test.js`, `event-translator.test.js`, `transcripts.test.js`, `conversation.test.js` (stub `vscode`), `conversation-host.test.js` (F-2 with the fake CLI, hidden permission, close, open session, stale queue), `replay-log.test.js`, `drawer-logic.test.js`, `prompt-logic.test.js`, `mentions.test.js`, `session-model.test.js`, `panel-registry.test.js`, `mcp.test.js`, `error-card-uri.test.js`, `display.test.js`, `models.test.js`, `edit-log.test.js` (incl. the fake CLI "edit" scenario), `checkpoints.test.js`, `task-map.test.js`, `claude-tasks.test.js`, `agent-map.test.js`, `loop.test.js` (`loop-jobs`, `cron-next`, `self-turn`), `log-buffer.test.js`, `nav-server.test.js`, `nav-tools.test.js` (fake provider results for all nine tools, incl. the 2026-11-06 reliability fixes and `getDiagnostics`), `nav-vscode.test.js`, `usage-gauge.test.js` (Ollama window, breakdown, levels), `btw.test.js`, `btw-session.test.js`, `math-logic.test.js`. 316 tests in all (2026-11-23; `diagnostics-tracker.test.js` is new, `conversation`, `replay-log`, `nav-tools`, `nav-vscode`, `nav-results`, `model-english` grew); all pass on Windows; on Linux `chmod +x dev/fake-claude.js` first.

## .claude/
- `launch.json` — "chat-preview" server config.
