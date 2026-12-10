const test = require('node:test');
const assert = require('node:assert');
const { createStreamTranslator } = require('../src/panels/event-translator');

const se = (event) => ({ type: 'stream_event', event, parent_tool_use_id: null });

test('streamed thinking, text and tool blocks are finalized under the same keys', () => {
  const t = createStreamTranslator();
  const ev = [
    se({ type: 'message_start', message: { id: 'm1' } }),
    se({ type: 'content_block_start', index: 0, content_block: { type: 'thinking' } }),
    se({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'hmm' } }),
    se({ type: 'content_block_start', index: 1, content_block: { type: 'text' } }),
    se({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'Hi' } }),
    se({ type: 'content_block_start', index: 2, content_block: { type: 'tool_use', id: 'tu', name: 'Bash' } }),
    { type: 'assistant', message: { id: 'm1', model: 'x', content: [{ type: 'thinking', thinking: 'hmm' }] } },
    { type: 'assistant', message: { id: 'm1', model: 'x', content: [{ type: 'text', text: 'Hi' }] } },
    { type: 'assistant', message: { id: 'm1', model: 'x', content: [{ type: 'tool_use', id: 'tu', name: 'Bash', input: { command: 'ls' } }] } },
  ].flatMap(t);
  const keys = (kind) => ev.filter((e) => e.kind === kind).map((e) => e.key);
  assert.deepStrictEqual(keys('delta'), ['m1:0', 'm1:1']);
  assert.deepStrictEqual(keys('block'), ['m1:0', 'm1:1']);
  assert.deepStrictEqual(keys('tool'), ['m1:2', 'm1:2']);
  assert.deepStrictEqual(ev.filter((e) => e.kind === 'tool').pop().input, { command: 'ls' });
});

test('sub-agent traffic is hidden; synthetic messages are left to the result line', () => {
  const t = createStreamTranslator();
  assert.deepStrictEqual(t({ type: 'assistant', parent_tool_use_id: 'x', message: { content: [{ type: 'text', text: 'a' }] } }), []);
  assert.deepStrictEqual(t({ type: 'assistant', message: { model: '<synthetic>', content: [{ type: 'text', text: 'Not logged in' }] } }), []);
  const [r] = t({ type: 'result', subtype: 'success', is_error: true, result: 'Not logged in', duration_ms: 70 });
  assert.strictEqual(r.isError, true);
  assert.strictEqual(r.errorText, 'Not logged in');
});

test('init line carries skills and terminal-only commands when reported', () => {
  const t = createStreamTranslator();
  const [s] = t({ type: 'system', subtype: 'init', session_id: 's', skills: ['review'], terminal_slash_commands: ['doctor'] });
  assert.deepStrictEqual(s.skills, ['review']);
  assert.deepStrictEqual(s.terminalOnly, ['doctor']);
});

test('tool results and the init line', () => {
  const t = createStreamTranslator();
  const [s] = t({ type: 'system', subtype: 'init', session_id: 'sid', model: 'm', permissionMode: 'plan', cwd: 'c' });
  assert.deepStrictEqual(s, { kind: 'session', sessionId: 'sid', model: 'm', permissionMode: 'plan', cwd: 'c' });
  const [r] = t({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'tu', content: 'out', is_error: false }] } });
  assert.deepStrictEqual(r, { kind: 'toolResult', toolUseId: 'tu', text: 'out', isError: false });
});

test('a replayed user message shows no item for the injected editor-context blocks', () => {
  const t = createStreamTranslator();
  const ctxFile = '<ide_opened_file>The user opened the file a.js in the IDE. This may or may not be related to the current task.</ide_opened_file>';
  const ctxSel = '<ide_selection>The user selected the lines 1 to 2 from a.js:\nx\n\nThis may or may not be related to the current task.</ide_selection>';
  const replay = { type: 'user', uuid: 'u1', isReplay: true, message: { role: 'user', content: [
    { type: 'text', text: ctxFile }, { type: 'text', text: ctxSel }, { type: 'text', text: 'fix it' },
  ] } };
  assert.deepStrictEqual(t(replay), []);
  const withResult = { type: 'user', message: { content: [{ type: 'text', text: ctxFile }, { type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } };
  assert.deepStrictEqual(t(withResult), [{ kind: 'toolResult', toolUseId: 't1', text: 'ok', isError: false }]);
  // Injected text is never shown as the model's own text either.
  const asst = { type: 'assistant', message: { id: 'm1', content: [{ type: 'text', text: ctxFile }, { type: 'text', text: 'done' }] } };
  assert.deepStrictEqual(t(asst).map((e) => e.text), ['done']);
});

// ---------------------------------------------------------------------------------------------
// "Show all CLI activity": everything the CLI says about the process becomes a row. The translator
// does not look at the claudeLocal.showAllActivity setting (the webview hides the rows with CSS).
// ---------------------------------------------------------------------------------------------

const activities = (evs) => evs.filter((e) => e.kind === 'activity');
const sys = (subtype, extra) => ({ type: 'system', subtype, session_id: 's', ...extra });
const field = (ev, label) => (ev.fields || []).find((f) => f.label === label);

test('init keeps the session event and adds a collapsed "session start" row with counts', () => {
  const t = createStreamTranslator();
  const out = t(sys('init', {
    model: 'qwen', cwd: '/w', permissionMode: 'default', claude_code_version: '2.1.246',
    tools: ['Bash', 'Read', 'Edit'], slash_commands: ['compact', 'review'],
    mcp_servers: [{ name: 'nav', status: 'connected' }, { name: 'x', status: 'failed' }],
  }));
  assert.strictEqual(out[0].kind, 'session');
  const [row] = activities(out);
  assert.strictEqual(out.length, 2);
  assert.strictEqual(row.variant, 'session');
  assert.strictEqual(row.title, 'התחלת סשן');
  assert.strictEqual(row.preview, 'qwen · default');
  assert.strictEqual(field(row, 'model').value, 'qwen');
  assert.strictEqual(field(row, 'cwd').value, '/w');
  assert.strictEqual(field(row, 'version').value, '2.1.246');
  assert.strictEqual(field(row, 'tools').value, '3');
  assert.strictEqual(field(row, 'slash commands').value, '2');
  assert.strictEqual(field(row, 'mcp').value, 'nav (connected), x (failed)');
});

test('init without optional fields still gives a row', () => {
  const t = createStreamTranslator();
  const out = t(sys('init', {}));
  assert.deepStrictEqual(out.map((e) => e.kind), ['session', 'activity']);
  assert.strictEqual(field(out[1], 'tools'), undefined);
});

test('system lines owned by other features or only a spinner word make no row', () => {
  const t = createStreamTranslator();
  for (const sub of ['task_started', 'task_progress', 'task_updated', 'task_notification', 'background_tasks_changed']) {
    assert.deepStrictEqual(t(sys(sub, { task_id: 'a' })), [], sub);
  }
  assert.deepStrictEqual(t(sys('status', { status: 'compacting' })), [{ kind: 'status', status: 'compacting' }]);
  assert.deepStrictEqual(t(sys('status', { status: null })), []);
});

test('compact_boundary: Hebrew row with trigger and token count', () => {
  const t = createStreamTranslator();
  const [row] = t(sys('compact_boundary', { compact_metadata: { trigger: 'auto', pre_tokens: 150000 } }));
  assert.strictEqual(row.kind, 'activity');
  assert.strictEqual(row.variant, 'compact');
  assert.strictEqual(row.title, 'כיווץ השיחה');
  assert.strictEqual(field(row, 'trigger').value, 'auto');
  assert.strictEqual(field(row, 'pre_tokens').value, '150000');
  assert.strictEqual(row.preview, 'auto · 150000');
  const [full] = t(sys('compact_boundary', { compact_metadata: { trigger: 'manual', pre_tokens: 9, post_tokens: 3, duration_ms: 1200 } }));
  assert.strictEqual(field(full, 'post_tokens').value, '3');
  assert.strictEqual(field(full, 'duration_ms').value, '1200');
  // The type nests the metadata: top-level fields are not read.
  assert.strictEqual(field(t(sys('compact_boundary', { trigger: 'auto', pre_tokens: 5 }))[0], 'trigger'), undefined);
  // No metadata at all: still a row.
  assert.strictEqual(t(sys('compact_boundary', {}))[0].title, 'כיווץ השיחה');
});

test('hook events: started, progress and response with outcome, exit code and output', () => {
  const t = createStreamTranslator();
  const [started] = t(sys('hook_started', { hook_id: 'h1', hook_name: 'PreToolUse:Bash', hook_event: 'PreToolUse' }));
  assert.strictEqual(started.variant, 'hook');
  assert.strictEqual(started.title, 'הוק התחיל');
  assert.strictEqual(started.tag, 'PreToolUse:Bash');
  const [progress] = t(sys('hook_progress', { hook_name: 'PreToolUse:Bash', stdout: 'working', stderr: '' }));
  assert.strictEqual(progress.title, 'התקדמות הוק');
  assert.match(progress.text, /working/);
  const [done] = t(sys('hook_response', { hook_name: 'PreToolUse:Bash', hook_event: 'PreToolUse', outcome: 'error', exit_code: 2, stdout: 'out', stderr: 'bad thing' }));
  assert.strictEqual(done.title, 'הוק הסתיים');
  assert.strictEqual(done.level, 'error');
  assert.strictEqual(field(done, 'outcome').value, 'error');
  assert.strictEqual(field(done, 'exit code').value, '2');
  assert.strictEqual(done.text, 'stdout:\nout\n\nstderr:\nbad thing');
  const [ok] = t(sys('hook_response', { hook_name: 'h', outcome: 'success', exit_code: 0 }));
  assert.strictEqual(ok.level, undefined);
  assert.strictEqual(ok.text, undefined);
});

test('api_retry shows attempt, delay and error; local_command_output shows its content', () => {
  const t = createStreamTranslator();
  const [retry] = t(sys('api_retry', { attempt: 2, max_retries: 10, retry_delay_ms: 4000, error_status: 529, error: 'overloaded' }));
  assert.strictEqual(retry.variant, 'retry');
  assert.strictEqual(retry.title, 'ניסיון חוזר ל-API');
  assert.strictEqual(retry.level, 'warn');
  assert.strictEqual(retry.preview, '2/10 · 4 שנ׳ · overloaded');
  assert.strictEqual(field(retry, 'status').value, '529');
  const [objErr] = t(sys('api_retry', { attempt: 1, error: { message: 'x' } }));
  assert.strictEqual(field(objErr, 'error'), undefined);
  const [local] = t(sys('local_command_output', { content: 'Context: 12%' }));
  assert.strictEqual(local.variant, 'local');
  assert.strictEqual(local.title, 'פלט פקודה מקומית');
  assert.strictEqual(local.text, 'Context: 12%');
});

test('an unknown system subtype becomes a generic row with pretty JSON', () => {
  const t = createStreamTranslator();
  const [row] = t(sys('brand_new_subtype', { files: ['a'] }));
  assert.strictEqual(row.variant, 'generic');
  assert.strictEqual(row.title, 'אירוע CLI');
  assert.strictEqual(row.tag, 'system/brand_new_subtype');
  assert.deepStrictEqual(JSON.parse(row.json), { type: 'system', subtype: 'brand_new_subtype', session_id: 's', files: ['a'] });
  assert.ok(row.json.includes('\n'));
});

test('generic JSON is cut at 20000 characters with a note', () => {
  const t = createStreamTranslator();
  const [row] = t({ type: 'mystery', blob: 'x'.repeat(50000) });
  assert.strictEqual(row.tag, 'mystery');
  assert.ok(row.json.startsWith('{'));
  assert.ok(row.json.length < 20200);
  assert.match(row.json, /\n… \(נחתך: \d+ תווים\)$/);
});

test('top-level types: tool_use_summary, rate_limit_event, auth_status and unknown ones are rows', () => {
  const t = createStreamTranslator();
  const [sum] = t({ type: 'tool_use_summary', summary: 'Read three files', preceding_tool_use_ids: ['a', 'b'] });
  assert.strictEqual(sum.variant, 'toolSummary');
  assert.strictEqual(sum.title, 'סיכום כלים');
  assert.strictEqual(sum.text, 'Read three files');
  const [rate] = t({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed_warning', resetsAt: 1700000000, rateLimitType: 'five_hour' } });
  assert.strictEqual(rate.variant, 'rateLimit');
  assert.strictEqual(rate.title, 'מגבלת קצב');
  assert.strictEqual(field(rate, 'status').value, 'allowed_warning');
  assert.strictEqual(rate.level, 'warn');
  assert.strictEqual(field(rate, 'resetsAt').value, '1700000000');
  assert.strictEqual(field(rate, 'rateLimitType').value, 'five_hour');
  const info = (status, extra) => t({ type: 'rate_limit_event', rate_limit_info: { status, ...extra } })[0];
  assert.strictEqual(info('allowed').level, undefined);
  assert.strictEqual(info('rejected', { utilization: 1, overageStatus: 'rejected' }).level, 'error');
  assert.strictEqual(field(info('rejected', { utilization: 1, overageStatus: 'rejected' }), 'utilization').value, '1');
  assert.strictEqual(field(info('rejected', { overageStatus: 'allowed' }), 'overageStatus').value, 'allowed');
  const [auth] = t({ type: 'auth_status', isAuthenticating: false, output: ['visit url'], error: 'denied' });
  assert.strictEqual(auth.variant, 'auth');
  assert.strictEqual(auth.title, 'אימות');
  assert.strictEqual(auth.level, 'error');
  assert.match(auth.text, /visit url/);
  const [unk] = t({ type: 'brand_new', x: 1 });
  assert.strictEqual(unk.variant, 'generic');
  assert.strictEqual(unk.tag, 'brand_new');
});

test('tool_progress becomes an elapsed time for the tool row, with no row of its own', () => {
  const t = createStreamTranslator();
  assert.deepStrictEqual(t({ type: 'tool_progress', tool_use_id: 'tu', tool_name: 'Bash', elapsed_time_seconds: 7.4 }),
    [{ kind: 'toolProgress', toolUseId: 'tu', elapsedSeconds: 7.4 }]);
  assert.deepStrictEqual(t({ type: 'tool_progress', tool_name: 'Bash' }), []); // no id to attach to
  // REPL and api-retry lines carry 0 or nothing: they must not reset the shown time.
  assert.deepStrictEqual(t({ type: 'tool_progress', tool_use_id: 'tu', elapsed_time_seconds: 0 }), []);
  assert.deepStrictEqual(t({ type: 'tool_progress', tool_use_id: 'tu' }), []);
  assert.strictEqual(t({ type: 'tool_progress', tool_use_id: 'tu', heartbeat: true, elapsed_time_seconds: 12 })[0].elapsedSeconds, 12);
});

test('noise is never a row: keep-alive, control lines, stream bookkeeping, signatures, sub-agent traffic', () => {
  const t = createStreamTranslator();
  for (const line of [
    { type: 'keep_alive' },
    { type: 'control_request', request_id: 'r', request: { subtype: 'can_use_tool' } },
    { type: 'control_response', response: {} },
    { type: 'control_cancel_request', request_id: 'r' },
    se({ type: 'message_start', message: { id: 'm' } }),
    se({ type: 'message_delta', delta: { stop_reason: 'end_turn' } }),
    se({ type: 'message_stop' }),
    se({ type: 'content_block_stop', index: 0 }),
    se({ type: 'ping' }),
    se({ type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'abc' } }),
    { type: 'tool_progress', tool_use_id: 'x', parent_tool_use_id: 'agent', elapsed_time_seconds: 1 },
    { type: 'system', subtype: 'hook_started', parent_tool_use_id: 'agent' },
    { type: 'mystery', parent_tool_use_id: 'agent' },
  ]) {
    assert.deepStrictEqual(t(line), [], JSON.stringify(line));
  }
});

test('an unknown stream event or delta type is a generic row (an unknown delta once per block)', () => {
  const t = createStreamTranslator();
  t(se({ type: 'message_start', message: { id: 'm1' } }));
  const [row] = t(se({ type: 'surprise', n: 1 }));
  assert.strictEqual(row.variant, 'generic');
  assert.strictEqual(row.tag, 'stream_event/surprise');
  const delta = se({ type: 'content_block_delta', index: 0, delta: { type: 'citations_delta', citation: { u: 1 } } });
  const first = t(delta);
  assert.strictEqual(first[0].tag, 'stream_event/content_block_delta/citations_delta');
  assert.deepStrictEqual(t(delta), []);
});

test('an unknown assistant content block is a generic row; known ones are unchanged', () => {
  const t = createStreamTranslator();
  const out = t({ type: 'assistant', message: { id: 'm1', model: 'x', content: [{ type: 'server_tool_use', id: 's1', name: 'web_search', input: { q: 1 } }, { type: 'text', text: 'ok' }] } });
  assert.deepStrictEqual(out.map((e) => e.kind), ['activity', 'block']);
  assert.strictEqual(out[0].tag, 'assistant/server_tool_use');
});

test('streamed tool input: pieces build the input live; the final tool_use still wins', () => {
  const t = createStreamTranslator();
  t(se({ type: 'message_start', message: { id: 'm1' } }));
  t(se({ type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'tu', name: 'Bash' } }));
  const piece = (s) => t(se({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: s } }));
  const live = [];
  for (const s of ['{"comm', 'and":"echo ', 'a-fairly-long-command-line-that-keeps-growing', ' and growing', '"}']) live.push(...piece(s));
  assert.ok(live.length >= 1);
  for (const ev of live) {
    // Its own kind: consumers of `tool` events (plan tracking, edit log, gauge refresh) never see it.
    assert.strictEqual(ev.kind, 'toolInput');
    assert.strictEqual(ev.id, 'tu');
    assert.strictEqual(ev.key, 'm1:0');
  }
  assert.deepStrictEqual(live[live.length - 1].input, { command: 'echo a-fairly-long-command-line-that-keeps-growing and growing' });
  const [fin] = t({ type: 'assistant', message: { id: 'm1', model: 'x', content: [{ type: 'tool_use', id: 'tu', name: 'Bash', input: { command: 'echo done' } }] } });
  assert.strictEqual(fin.final, true);
  assert.strictEqual(fin.key, 'm1:0');
  assert.deepStrictEqual(fin.input, { command: 'echo done' });
});

test('streamed tool input with nothing readable yet keeps the raw text; garbage deltas do not throw', () => {
  const t = createStreamTranslator();
  t(se({ type: 'message_start', message: { id: 'm1' } }));
  t(se({ type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'tu', name: 'X' } }));
  const out = t(se({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{"co' } }));
  assert.strictEqual(out[0].partialJson, '{"co');
  assert.deepStrictEqual(out[0].input, {});
  // A delta for a block that never started as a tool, and one without text: nothing, no throw.
  assert.deepStrictEqual(t(se({ type: 'content_block_delta', index: 9, delta: { type: 'input_json_delta', partial_json: '{}' } })), []);
  assert.deepStrictEqual(t(se({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta' } })), []);
});

test('streamed tool input: nothing while the text is empty or does not start an object', () => {
  const t = createStreamTranslator();
  t(se({ type: 'message_start', message: { id: 'm1' } }));
  t(se({ type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'tu', name: 'X' } }));
  const piece = (s) => t(se({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: s } }));
  assert.deepStrictEqual(piece(''), []);
  assert.deepStrictEqual(piece('  '), []);
  assert.deepStrictEqual(piece('[not json'), []);
});

// Starts a Write tool at index `i` of message m1 and returns a feeder for its pieces.
function toolFeeder(t, i, id) {
  t(se({ type: 'content_block_start', index: i, content_block: { type: 'tool_use', id, name: 'Write' } }));
  return (s) => t(se({ type: 'content_block_delta', index: i, delta: { type: 'input_json_delta', partial_json: s } }));
}

test('two tool_use blocks streaming at once keep their own id, key and input', () => {
  const t = createStreamTranslator();
  t(se({ type: 'message_start', message: { id: 'm1' } }));
  const a = toolFeeder(t, 0, 'ta');
  const b = toolFeeder(t, 1, 'tb');
  const out = [...a('{"file_path":"/a.js"'), ...b('{"file_path":"/b.js"'), ...a(',"content":"x"}'), ...b(',"content":"y"}')];
  assert.deepStrictEqual(out.map((e) => [e.id, e.key]), [['ta', 'm1:0'], ['tb', 'm1:1'], ['ta', 'm1:0'], ['tb', 'm1:1']]);
  assert.deepStrictEqual(out[2].input, { file_path: '/a.js', content: 'x' });
  assert.deepStrictEqual(out[3].input, { file_path: '/b.js', content: 'y' });
});

test('streamed tool input throttle: the first piece always posts, small growth waits, 80 characters post, complete posts once', () => {
  const t = createStreamTranslator();
  t(se({ type: 'message_start', message: { id: 'm1' } }));
  const feed = toolFeeder(t, 0, 'tu');
  assert.strictEqual(feed('{"content":"').length, 1); // first piece, 12 characters
  assert.strictEqual(feed('a'.repeat(79)).length, 0); // 79 more: under the 80 step
  assert.strictEqual(feed('a').length, 1); // exactly 80 since the last post
  assert.strictEqual(feed('b'.repeat(20)).length, 0); // 20 < max(80, 25% of the sent length)
  const done = feed('"}'); // the end of the object posts even though it is tiny
  assert.strictEqual(done.length, 1);
  assert.strictEqual(done[0].input.content.length, 80 + 20);
  assert.deepStrictEqual(feed(' '), []); // nothing re-posts after the object is complete
  assert.deepStrictEqual(feed(' '), []);
});

test('a streamed piece that arrives after the final assistant tool_use emits nothing', () => {
  const t = createStreamTranslator();
  t(se({ type: 'message_start', message: { id: 'm1' } }));
  const feed = toolFeeder(t, 0, 'tu');
  feed('{"content":"abc"}');
  t({ type: 'assistant', message: { id: 'm1', model: 'x', content: [{ type: 'tool_use', id: 'tu', name: 'Write', input: { content: 'abc' } }] } });
  assert.deepStrictEqual(feed('{"late":1}'), []);
});

test('a long streamed input parses the buffer only for the posts it makes, not for every piece', () => {
  const t = createStreamTranslator();
  t(se({ type: 'message_start', message: { id: 'm1' } }));
  const feed = toolFeeder(t, 0, 'tu');
  feed('{"content":"');
  const started = Date.now();
  for (let i = 0; i < 20000; i++) feed('x'.repeat(10)); // 200 KB in 20,000 pieces
  assert.ok(Date.now() - started < 1500, `took ${Date.now() - started} ms`);
});

test('streamed tool input is throttled: a long input does not emit one event per piece', () => {
  const t = createStreamTranslator();
  t(se({ type: 'message_start', message: { id: 'm1' } }));
  t(se({ type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'tu', name: 'Write' } }));
  let emitted = 0;
  const first = t(se({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{"content":"' } }));
  emitted += first.length;
  for (let i = 0; i < 2000; i++) emitted += t(se({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: 'abcdefghij' } })).length;
  assert.ok(emitted > 5, `emitted ${emitted}`);
  assert.ok(emitted < 200, `emitted ${emitted}`);
});

test('result carries turn count, denied tools and subtype; cost is never carried', () => {
  const t = createStreamTranslator();
  const [r] = t({ type: 'result', subtype: 'error_max_turns', is_error: false, num_turns: 12, duration_ms: 5, total_cost_usd: 0.42,
    permission_denials: [{ tool_name: 'Bash', tool_use_id: 'a', tool_input: {} }, { tool_name: 'Edit' }, { nope: 1 }, 'x'] });
  assert.strictEqual(r.isError, true);
  assert.strictEqual(r.subtype, 'error_max_turns');
  assert.strictEqual(r.numTurns, 12);
  assert.deepStrictEqual(r.permissionDenials, ['Bash', 'Edit']);
  assert.strictEqual(JSON.stringify(r).includes('0.42'), false);
  const [ok] = t({ type: 'result', subtype: 'success', is_error: false, duration_ms: 5, permission_denials: [] });
  assert.strictEqual(ok.numTurns, undefined);
  assert.strictEqual(ok.permissionDenials, undefined);
  assert.strictEqual(t({ type: 'result', subtype: 'success', num_turns: 0 })[0].numTurns, 0);
});

test('user lines from the CLI: local command output, compaction summary, meta text', () => {
  const t = createStreamTranslator();
  const user = (content, extra) => ({ type: 'user', message: { role: 'user', content }, ...extra });
  const [out] = t(user('<local-command-stdout>Context usage 12%</local-command-stdout>'));
  assert.strictEqual(out.variant, 'local');
  assert.strictEqual(out.text, 'Context usage 12%');
  const [err] = t(user([{ type: 'text', text: '<local-command-stderr>boom</local-command-stderr>' }]));
  assert.strictEqual(err.text, 'boom');
  assert.strictEqual(err.level, 'error');
  // The command's own echo duplicates the user's bubble: no row.
  assert.deepStrictEqual(t(user('<command-name>/compact</command-name><command-args>keep tests</command-args>')), []);
  assert.deepStrictEqual(t(user('<command-message>compact</command-message>\n<command-name>/compact</command-name>')), []);
  // Also when marked meta (otherwise it would become a meta-text notice row).
  assert.deepStrictEqual(t(user('<command-name>/compact</command-name>', { isSynthetic: true })), []);
  const [sum] = t(user('Summary of the earlier conversation...', { isSynthetic: true }));
  assert.strictEqual(sum.variant, 'notice');
  assert.strictEqual(sum.title, 'הודעה פנימית של ה-CLI');
  assert.strictEqual(sum.text, 'Summary of the earlier conversation...');
  // isMeta / isCompactSummary never appear on the live stream: alone they make no row.
  assert.deepStrictEqual(t(user('Base directory for this skill: /x', { isMeta: true })), []);
  assert.deepStrictEqual(t(user('summary', { isCompactSummary: true })), []);
  const [meta] = t(user([{ type: 'text', text: 'Base directory for this skill: /x' }], { isSynthetic: true }));
  assert.strictEqual(meta.variant, 'notice');
  assert.strictEqual(meta.text, 'Base directory for this skill: /x');
});

test('user lines: the typed text, editor context and CLI reminders never become rows', () => {
  const t = createStreamTranslator();
  const user = (content, extra) => ({ type: 'user', message: { role: 'user', content }, ...extra });
  assert.deepStrictEqual(t(user('fix the bug')), []);
  assert.deepStrictEqual(t(user([{ type: 'text', text: 'fix the bug' }], { isReplay: true })), []);
  assert.deepStrictEqual(t(user('<ide_opened_file>a.js</ide_opened_file>', { isSynthetic: true })), []);
  assert.deepStrictEqual(t(user('<ide_diagnostics>x</ide_diagnostics>')), []);
  assert.deepStrictEqual(t(user([{ type: 'text', text: '<system-reminder>r</system-reminder>' }], { isSynthetic: true })), []);
  assert.deepStrictEqual(t(user('[Request interrupted by user]')), []);
  // A tool result next to a local command output: both.
  const both = t(user([{ type: 'tool_result', tool_use_id: 'a', content: 'ok' }, { type: 'text', text: '<local-command-stdout>o</local-command-stdout>' }]));
  assert.deepStrictEqual(both.map((e) => e.kind), ['toolResult', 'activity']);
});

test('known system subtypes get their own Hebrew rows', () => {
  const t = createStreamTranslator();
  const one = (subtype, extra) => t(sys(subtype, extra));
  const [info] = one('informational', { content: 'hello', level: 'info' });
  assert.deepStrictEqual([info.title, info.text, info.level], ['הודעת CLI', 'hello', undefined]);
  assert.strictEqual(one('informational', { content: 'x', level: 'warning' })[0].level, 'warn');
  for (const level of ['notice', 'suggestion']) assert.strictEqual(one('informational', { content: 'x', level })[0].level, undefined);
  const [denied] = one('permission_denied', { tool_name: 'Bash', message: 'no', decision_reason: 'rule' });
  assert.deepStrictEqual([denied.title, denied.tag, denied.text, denied.level, field(denied, 'decision_reason').value], ['הרשאה נדחתה', 'Bash', 'no', 'warn', 'rule']);
  const [note] = one('notification', { text: 'hi', priority: 'high' });
  assert.deepStrictEqual([note.title, note.text, field(note, 'priority').value], ['התראה', 'hi', 'high']);
  const [fb] = one('model_refusal_fallback', { content: 'c', original_model: 'a', fallback_model: 'b', direction: 'retry' });
  assert.deepStrictEqual([fb.title, fb.level, field(fb, 'original_model').value, field(fb, 'fallback_model').value, field(fb, 'direction').value, fb.text],
    ['המודל סירב — מעבר למודל חלופי', 'warn', 'a', 'b', 'retry', 'c']);
  const [nofb] = one('model_refusal_no_fallback', { content: 'c', original_model: 'a' });
  assert.deepStrictEqual([nofb.title, nofb.level, field(nofb, 'original_model').value, nofb.text], ['המודל סירב', 'error', 'a', 'c']);
  const [plug] = one('plugin_install', { status: 'failed', name: 'p', error: 'bad' });
  assert.deepStrictEqual([plug.title, plug.preview, plug.level, plug.text], ['התקנת תוסף', 'failed p', 'error', 'bad']);
  assert.strictEqual(one('plugin_install', { status: 'installed', name: 'p' })[0].level, undefined);
  const [files] = one('files_persisted', { files: [{ filename: 'a', file_id: '1' }], failed: [{ filename: 'b', error: 'e1' }, { filename: 'c', error: 'e2' }] });
  assert.deepStrictEqual([files.title, field(files, 'files').value, field(files, 'failed').value, files.text], ['קבצים נשמרו', '1', '2', 'b: e1\nc: e2']);
  const [mem] = one('memory_recall', { mode: 'select', memories: [{ path: '/m/a.md', scope: 'team' }, { path: '/m/b.md', scope: 'personal' }] });
  assert.deepStrictEqual([mem.title, field(mem, 'mode').value, mem.text], ['שליפת זיכרון', 'select', '/m/a.md (team)\n/m/b.md (personal)']);
  const [mirror] = one('mirror_error', { error: 'oops' });
  assert.deepStrictEqual([mirror.title, mirror.text, mirror.level], ['שגיאת שיקוף', 'oops', 'error']);
  const [elic] = one('elicitation_complete', { mcp_server_name: 'srv' });
  assert.deepStrictEqual([elic.title, field(elic, 'mcp_server_name').value], ['בקשת MCP הושלמה', 'srv']);
  const [down] = one('worker_shutting_down', { reason: 'restart' });
  assert.deepStrictEqual([down.title, down.text, down.level], ['התהליך נסגר', 'restart', 'warn']);
  const [ctl] = one('control_request_progress', { status: 'api_retry', attempt: 2, max_retries: 5 });
  assert.deepStrictEqual([ctl.title, ctl.level, field(ctl, 'status').value, field(ctl, 'attempt').value, field(ctl, 'max_retries').value], ['התקדמות בקשת בקרה', 'warn', 'api_retry', '2', '5']);
  assert.strictEqual(one('control_request_progress', { status: 'started' })[0].level, undefined);
  const [cmds] = one('commands_changed', { commands: [{}, {}, {}] });
  assert.deepStrictEqual([cmds.title, field(cmds, 'commands').value], ['רשימת הפקודות עודכנה', '3']);
  // Missing fields still give a row (never a generic one for a known subtype).
  for (const sub of ['informational', 'permission_denied', 'notification', 'plugin_install', 'files_persisted', 'memory_recall', 'commands_changed']) {
    assert.strictEqual(one(sub, {})[0].variant, 'notice', sub);
  }
});

test('thinking_tokens and session_state_changed make no row', () => {
  const t = createStreamTranslator();
  assert.deepStrictEqual(t(sys('thinking_tokens', { estimated_tokens: 10, estimated_tokens_delta: 2 })), []);
  assert.deepStrictEqual(t(sys('session_state_changed', { state: 'running' })), []);
});

test('prompt_suggestion and conversation_reset are rows of their own', () => {
  const t = createStreamTranslator();
  const [sug] = t({ type: 'prompt_suggestion', suggestion: 'run the tests' });
  assert.deepStrictEqual([sug.variant, sug.title, sug.text], ['notice', 'הצעה להמשך', 'run the tests']);
  const [reset] = t({ type: 'conversation_reset', new_conversation_id: 'abc' });
  assert.deepStrictEqual([reset.title, field(reset, 'new_conversation_id').value], ['השיחה אופסה', 'abc']);
});

test('garbage lines never throw', () => {
  const t = createStreamTranslator();
  const lines = [
    null, undefined, 5, 'str', [], {}, { type: 5 }, { type: 'system' }, { type: 'system', subtype: 7 },
    sys('compact_boundary', { compact_metadata: 'x' }), sys('hook_response', { exit_code: {}, stdout: 5 }),
    sys('api_retry', { attempt: 'a', retry_delay_ms: {} }), sys('init', { tools: 'x', mcp_servers: [null, 5, { name: {} }] }),
    { type: 'stream_event' }, { type: 'stream_event', event: null }, se({ type: 'content_block_delta' }),
    se({ type: 'content_block_delta', index: 0, delta: null }),
    { type: 'assistant', message: null }, { type: 'assistant', message: { content: [null, 5, { type: 'x' }] } },
    { type: 'user', message: { content: [null, 5, { type: 'text' }] } }, { type: 'user', message: null },
    { type: 'result' }, { type: 'result', permission_denials: 'x', num_turns: 'y' },
    { type: 'rate_limit_event' }, { type: 'auth_status' }, { type: 'prompt_suggestion' }, { type: 'conversation_reset' },
    sys('files_persisted', { files: 5, failed: [null, 5] }), sys('memory_recall', { memories: [null, 5] }), sys('informational', { content: {} }), { type: 'tool_use_summary' }, { type: 'tool_progress', tool_use_id: {} },
  ];
  for (const line of lines) assert.doesNotThrow(() => t(line), JSON.stringify(line));
  const circular = { type: 'weird' };
  circular.self = circular;
  assert.doesNotThrow(() => t(circular));
});

test('fake CLI "activity" scenario: every process line becomes the expected row and nothing else is dropped', async () => {
  const path = require('node:path');
  const { CliProcess } = require('../src/cli/process');
  const proc = new CliProcess({
    claudePath: process.execPath,
    args: [path.join(__dirname, '..', 'dev', 'fake-claude.js'), '--permission-mode', 'bypassPermissions'],
    cwd: process.cwd(),
    env: process.env,
    log: () => {},
  });
  const t = createStreamTranslator();
  const events = [];
  const done = new Promise((resolve) => proc.on('message', (m) => {
    events.push(...t(m));
    if (m.type === 'result') resolve();
  }));
  await proc.request('initialize', {}, 10000);
  proc.sendUserText('show activity');
  await done;
  proc.kill();

  const kinds = (k) => events.filter((e) => e.kind === k);
  assert.deepStrictEqual(activities(events).map((e) => e.variant), ['session', 'hook', 'hook', 'compact', 'retry', 'notice', 'notice', 'notice', 'toolSummary', 'local', 'rateLimit', 'generic']);
  assert.strictEqual(activities(events)[11].tag, 'fake_unknown_type');
  assert.deepStrictEqual(activities(events).slice(5, 8).map((e) => e.title), ['הודעת CLI', 'הרשאה נדחתה', 'הודעה פנימית של ה-CLI']);
  assert.strictEqual(activities(events)[6].level, 'warn');
  assert.strictEqual(activities(events)[10].level, 'warn'); // allowed_warning
  assert.strictEqual(kinds('toolInput').length >= 1, true);
  assert.deepStrictEqual(kinds('toolInput').pop().input, { command: 'echo streaming input' });
  assert.deepStrictEqual(kinds('toolProgress'), [{ kind: 'toolProgress', toolUseId: kinds('tool')[0].id, elapsedSeconds: 3 }]);
  assert.strictEqual(kinds('tool').pop().final, true);
  assert.strictEqual(kinds('toolResult').length, 1);
  assert.strictEqual(kinds('result')[0].numTurns, 1);
  assert.strictEqual(JSON.stringify(events).includes('0.0012'), false); // the cost is never carried
  assert.ok(kinds('block').some((b) => /פעילות/.test(b.text)));
});

test('long text parts are cut at 20000 characters with the same note as the JSON', () => {
  const t = createStreamTranslator();
  const big = 'y'.repeat(30000);
  const note = /\n… \(נחתך: \d+ תווים\)$/;
  const user = (content, extra) => ({ type: 'user', message: { role: 'user', content }, ...extra });
  const rows = [
    t(sys('hook_response', { hook_name: 'h', stdout: big }))[0],
    t(sys('local_command_output', { content: big }))[0],
    t({ type: 'tool_use_summary', summary: big })[0],
        t(user(`<local-command-stdout>${big}</local-command-stdout>`))[0],
    t(user(big, { isSynthetic: true }))[0],
  ];
  for (const row of rows) {
    assert.ok(row.text.length < 20100, row.variant);
    assert.match(row.text, note, row.variant);
  }
  assert.match(t(sys('local_command_output', { content: big }))[0].text, /נחתך: 10000 תווים/);
  assert.strictEqual(t(sys('local_command_output', { content: 'short' }))[0].text, 'short');
});

test('a line that makes the translator fail is reported once per type, shown as an error row, and the stream goes on', () => {
  const failures = [];
  const t = createStreamTranslator({ onError: (err, msg) => failures.push([err.message, msg.type, msg.subtype]) });
  // A getter that throws stands in for an unexpected shape.
  const bad = (type, subtype) => ({ type, subtype, get message() { throw new Error('boom'); } });
  const first = t(bad('assistant'));
  assert.strictEqual(first.length, 1);
  assert.strictEqual(first[0].kind, 'activity');
  assert.strictEqual(first[0].level, 'error');
  assert.strictEqual(first[0].tag, 'assistant');
  assert.match(first[0].text, /boom/);
  t(bad('assistant'));
  t(bad('assistant'));
  assert.deepStrictEqual(failures, [['boom', 'assistant', undefined]]);
  t(bad('user'));
  assert.deepStrictEqual(failures.map((f) => f[1]), ['assistant', 'user']);
  // A different subtype of the same type is its own failure.
  t(bad('user', 'x'));
  t(bad('user', 'y'));
  assert.deepStrictEqual(failures.slice(2).map((f) => f[2]), ['x', 'y']);
  assert.strictEqual(failures.length, 4);
  // Other lines still translate, and a throwing reporter changes nothing.
  assert.strictEqual(t({ type: 'result', subtype: 'success' })[0].kind, 'result');
  const quiet = createStreamTranslator({ onError: () => { throw new Error('reporter'); } });
  assert.strictEqual(quiet(bad('assistant'))[0].level, 'error');
});

test('the log line for a failed line names the type and subtype, never its content', () => {
  const { failureLogLine } = require('../src/panels/event-translator');
  const line = failureLogLine(new Error('boom'), { type: 'assistant', subtype: 'x', secret: 'TOPSECRET', message: { content: 'TOPSECRET' } });
  assert.strictEqual(line, 'translate failed: boom (type=assistant/x)');
  assert.strictEqual(failureLogLine(new Error('e'), { type: 'user' }), 'translate failed: e (type=user)');
  assert.strictEqual(failureLogLine('not an error', null), 'translate failed: unknown error (type=?)');
});

test('streamed tool input: braces and escaped quotes inside a string do not end the object early', () => {
  const t = createStreamTranslator();
  t(se({ type: 'message_start', message: { id: 'm1' } }));
  const feed = toolFeeder(t, 0, 'tu');
  assert.strictEqual(feed('{"content":"function f() { return \\"x\\"; }').length, 1);
  assert.deepStrictEqual(feed(' } more'), []); // still inside the string: not complete, small growth
  const done = feed('"}');
  assert.strictEqual(done.length, 1);
  assert.strictEqual(done[0].input.content, 'function f() { return "x"; } } more');
});
