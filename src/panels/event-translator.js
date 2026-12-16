// Turns live CLI stream-json lines into the small set of UI events the webview renders
// (src/history/transcript-events.js makes the same events from a transcript).
// Pure: no vscode, so it is unit-tested directly.
//
// UI events:
//   {kind:'session', sessionId, model, permissionMode, cwd}
//   {kind:'delta', key, blockType:'text'|'thinking', text}       streamed piece of a block
//   {kind:'block', key, blockType:'text'|'thinking', text}       final full text of a block
//   {kind:'tool', key, id, name, input, final}                    a tool call (final has full input)
//   {kind:'toolResult', toolUseId, text, isError}
//   {kind:'user', key, text}                                      a user message (transcripts only)
//   {kind:'result', isError, errorText, durationMs, inputTokens, outputTokens, subtype?, numTurns?, permissionDenials?}
//   {kind:'status', status}
//   {kind:'activity', variant, title, ...}                        a row for what the CLI reports about its process
//                                                                  (built by ./activity-events.js)
//   {kind:'toolProgress', toolUseId, elapsedSeconds}              a running tool's elapsed time
//   {kind:'toolInput', key, id, input, partialJson?}              a tool's input read so far from streamed
//                                                                  `input_json_delta` pieces (`partialJson` =
//                                                                  the raw text when it cannot be read)
//
// Everything the CLI sends is shown, so no line is dropped silently except these exceptions:
//   - sub-agent traffic (`parent_tool_use_id`): the agent cards show it (src/agents/agent-map.js);
//   - `keep_alive` and every `control_*` line: the control protocol handles them (src/cli/process.js);
//   - `system` lines of TASK_SUBTYPES (task_started, task_progress, task_updated, task_notification,
//     background_tasks_changed): owned by the task bars and agent cards (src/background, src/agents);
//   - `system/thinking_tokens` (repeats the streamed thinking, fires often) and `system/session_state_changed`
//     (never enabled by us; it would only repeat the busy state);
//   - `tool_progress` with a missing or zero `elapsed_time_seconds` (REPL and api-retry lines; heartbeats carry the time);
//   - `system/status` without a status text, and `<synthetic>` assistant messages (the `result` repeats them);
//   - stream events NOISE_STREAM_EVENTS (message_start/stop/delta, content_block_stop, ping) and the
//     `signature_delta` delta; text/thinking/input_json deltas are shown by their own events.
// Any other line becomes a generic `activity` row. The webview hides the activity rows when
// claudeLocal.showAllActivity is off; the translation itself does not depend on the setting.
// A line that makes the translator throw is reported through `onError` (once per type/subtype) and
// shown as an error row; the stream goes on.

const { toolResultEvents, isInjectedText } = require('../cli/content');
const { parsePartialJson } = require('./partial-json');
const activity = require('./activity-events');

// Stream bookkeeping and signatures: never a row. Control lines belong to the control protocol.
const NOISE_STREAM_EVENTS = new Set(['message_start', 'message_stop', 'message_delta', 'content_block_stop', 'ping']);
const NOISE_DELTAS = new Set(['signature_delta']);
const KNOWN_DELTAS = new Set(['text_delta', 'thinking_delta', 'input_json_delta']);
// A streamed tool input is re-posted when it grew by this much (and by a quarter), so a long Write
// is not sent piece by piece.
const INPUT_STEP_MIN = 80;

function resultEvent(msg) {
  const usage = msg.usage || {};
  const input = (usage.input_tokens || 0) + (usage.cache_read_input_tokens || 0) + (usage.cache_creation_input_tokens || 0);
  return {
    kind: 'result',
    isError: msg.is_error === true || msg.subtype !== 'success',
    errorText: msg.is_error ? String(msg.result || (msg.errors || []).join('\n') || msg.subtype) : '',
    durationMs: msg.duration_ms,
    inputTokens: input || undefined,
    outputTokens: usage.output_tokens || undefined,
    ...resultDetails(msg),
  };
}

// Extra facts of a result line (never the cost): the subtype, the turn count and the tools the
// permission check denied. Only present members are returned. (msg) -> object
function resultDetails(msg) {
  const out = {};
  if (typeof msg.subtype === 'string') out.subtype = msg.subtype;
  if (typeof msg.num_turns === 'number') out.numTurns = msg.num_turns;
  const denied = Array.isArray(msg.permission_denials)
    ? msg.permission_denials.map((d) => (activity.isObj(d) ? activity.str(d.tool_name) : '')).filter(Boolean)
    : [];
  if (denied.length) out.permissionDenials = denied;
  return out;
}

// "translate failed: <message> (type=<type>[/<subtype>])": what the log gets for a failed line. Only the
// type and subtype of the line are named, never its content. (err: unknown, msg: unknown) -> string
function failureLogLine(err, msg) {
  const message = err && typeof err.message === 'string' ? err.message : 'unknown error';
  const type = msg && typeof msg.type === 'string' ? msg.type : '?';
  const subtype = msg && typeof msg.subtype === 'string' ? `/${msg.subtype}` : '';
  return `translate failed: ${message} (type=${type}${subtype})`;
}

// opts.onError(err, msg): called once per type/subtype when a line makes the translator throw.
function createStreamTranslator(opts) {
  const onError = opts && typeof opts.onError === 'function' ? opts.onError : null;
  const reported = new Set();
  // msgId -> [{index, type, finalized}] for the blocks we streamed, so the final `assistant`
  // line updates the same UI block instead of adding a duplicate.
  const streamed = new Map();
  let currentMsgId = null;
  let extra = 0;
  // block key -> the streamed input of a tool_use:
  // {id, name, json, sentLen, input, completeSent, depth, inString, escaped, started}
  const toolInputs = new Map();
  // "key|delta type" of unknown deltas already shown (one row per block and type).
  const unknownDeltas = new Set();

  function claimKey(msgId, type) {
    for (const id of [msgId, currentMsgId]) {
      const list = id && streamed.get(id);
      const entry = list && list.find((b) => b.type === type && !b.finalized);
      if (entry) {
        entry.finalized = true;
        return `${id}:${entry.index}`;
      }
    }
    return `${msgId || 'm'}:f${extra++}`;
  }

  // Tracks the nesting of the streamed text piece by piece (cost: the piece), so "the object is
  // complete" is known without parsing the whole buffer.
  function scan(t, piece) {
    for (let i = 0; i < piece.length; i++) {
      const c = piece[i];
      if (t.inString) {
        if (t.escaped) t.escaped = false;
        else if (c === '\\') t.escaped = true;
        else if (c === '"') t.inString = false;
      } else if (c === '"') t.inString = true;
      else if (c === '{' || c === '[') { t.depth++; t.started = true; } else if (c === '}' || c === ']') t.depth--;
    }
  }

  // One more piece of a tool's input: a toolInput event with what can be read so far. Nothing while
  // the text is empty or not an object, nor while the growth since the last post is small (checked
  // before any parsing, so a long Write costs one parse per post, not one per piece).
  function onInputDelta(key, piece) {
    const t = toolInputs.get(key);
    if (!t || typeof piece !== 'string') return [];
    t.json += piece;
    if (t.json.trimStart().length === 0) return [];
    if (!t.json.trimStart().startsWith('{')) return [];
    scan(t, piece);
    const complete = t.started && t.depth === 0 && !t.inString;
    if (complete) {
      if (t.completeSent) return [];
    } else if (t.sentLen > 0 && t.json.length - t.sentLen < Math.max(INPUT_STEP_MIN, t.sentLen / 4)) {
      return [];
    }
    t.sentLen = t.json.length;
    t.completeSent = complete;
    const parsed = parsePartialJson(t.json);
    if (parsed) t.input = parsed;
    const ev = { kind: 'toolInput', key, id: t.id, input: t.input };
    // Nothing readable yet (or not an object at all): the raw text is all there is to show.
    if (!parsed || (!complete && Object.keys(parsed).length === 0)) ev.partialJson = t.json;
    return [ev];
  }

  function onStreamEvent(ev) {
    switch (ev.type) {
      case 'message_start':
        currentMsgId = (ev.message && ev.message.id) || `local-${extra++}`;
        streamed.set(currentMsgId, []);
        toolInputs.clear();
        unknownDeltas.clear();
        return [];
      case 'content_block_start': {
        const block = ev.content_block || {};
        const list = streamed.get(currentMsgId);
        if (!list) return [];
        const type = block.type === 'redacted_thinking' ? 'thinking' : block.type;
        list.push({ index: ev.index, type, finalized: false });
        const key = `${currentMsgId}:${ev.index}`;
        if (type === 'tool_use') {
          toolInputs.set(key, { id: block.id, name: block.name, json: '', sentLen: 0, input: {}, completeSent: false, depth: 0, inString: false, escaped: false, started: false });
          return [{ kind: 'tool', key, id: block.id, name: block.name, input: {}, final: false }];
        }
        return [];
      }
      case 'content_block_delta': {
        const d = ev.delta || {};
        const key = `${currentMsgId}:${ev.index}`;
        if (d.type === 'text_delta') return [{ kind: 'delta', key, blockType: 'text', text: d.text }];
        if (d.type === 'thinking_delta') return [{ kind: 'delta', key, blockType: 'thinking', text: d.thinking }];
        if (d.type === 'input_json_delta') return onInputDelta(key, d.partial_json);
        if (NOISE_DELTAS.has(d.type) || KNOWN_DELTAS.has(d.type)) return [];
        const kind = typeof d.type === 'string' ? d.type : 'unknown';
        if (unknownDeltas.has(`${key}|${kind}`)) return [];
        unknownDeltas.add(`${key}|${kind}`);
        return [activity.genericRow({ type: 'stream_event', event: ev }, `stream_event/content_block_delta/${kind}`)];
      }
      default: {
        if (NOISE_STREAM_EVENTS.has(ev.type) || ev.type === 'content_block_start') return [];
        return [activity.genericRow({ type: 'stream_event', event: ev }, typeof ev.type === 'string' ? `stream_event/${ev.type}` : 'stream_event')];
      }
    }
  }

  function onAssistant(message) {
    // CLI-made messages ("Not logged in", API errors) repeat in the `result` line that follows.
    if (message.model === '<synthetic>') return [];
    const out = [];
    for (const block of Array.isArray(message.content) ? message.content : []) {
      if (!block || typeof block !== 'object') continue;
      if (block.type === 'text') {
        if (isInjectedText(block.text || '')) continue; // editor context / CLI-injected text, never the model's words
        out.push({ kind: 'block', key: claimKey(message.id, 'text'), blockType: 'text', text: block.text || '' });
      } else if (block.type === 'thinking' || block.type === 'redacted_thinking') {
        out.push({ kind: 'block', key: claimKey(message.id, 'thinking'), blockType: 'thinking', text: block.thinking || '' });
      } else if (block.type === 'tool_use') {
        const key = claimKey(message.id, 'tool_use');
        toolInputs.delete(key);
        out.push({ kind: 'tool', key, id: block.id, name: block.name, input: block.input || {}, final: true });
      } else {
        out.push(activity.genericRow(block, `assistant/${typeof block.type === 'string' ? block.type : 'unknown'}`));
      }
    }
    return out;
  }

  function onSystem(msg) {
    if (msg.subtype === 'init') {
      const ev = { kind: 'session', sessionId: msg.session_id, model: msg.model, permissionMode: msg.permissionMode, cwd: msg.cwd };
      if (Array.isArray(msg.skills)) ev.skills = msg.skills.map(String);
      if (Array.isArray(msg.terminal_slash_commands)) ev.terminalOnly = msg.terminal_slash_commands.map(String);
      return [ev, activity.initRow(msg)];
    }
    if (msg.subtype === 'status') return msg.status ? [{ kind: 'status', status: msg.status }] : [];
    return activity.systemRows(msg);
  }

  function onUser(msg) {
    // A replayed or echoed user message: its tool results are shown, and what the CLI itself put in
    // it (local command output, summaries). Its typed text (drawn by the webview itself) and the
    // injected editor context never are.
    const content = msg.message && msg.message.content;
    const results = Array.isArray(content) ? toolResultEvents(content) : [];
    return results.concat(activity.userRows(msg));
  }

  function onToolProgress(msg) {
    const seconds = msg.elapsed_time_seconds;
    if (typeof msg.tool_use_id !== 'string' || typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds === 0) return [];
    return [{ kind: 'toolProgress', toolUseId: msg.tool_use_id, elapsedSeconds: seconds }];
  }

  function dispatch(msg) {
    if (typeof msg.type !== 'string') return [];
    if (msg.type === 'keep_alive' || msg.type.startsWith('control_')) return [];
    switch (msg.type) {
      case 'system': return onSystem(msg);
      case 'stream_event': return onStreamEvent(msg.event || {});
      case 'assistant': return onAssistant(msg.message || {});
      case 'user': return onUser(msg);
      case 'result': return [resultEvent(msg)];
      case 'tool_progress': return onToolProgress(msg);
      default: return activity.topLevelRows(msg) || [activity.genericRow(msg, msg.type)];
    }
  }

  return function translate(msg) {
    // Sub-agent traffic (Agent/Task tool) stays out of the main thread; the agent cards show it
    // (src/agents/agent-map.js reads the same raw lines).
    if (!msg || typeof msg !== 'object' || msg.parent_tool_use_id) return [];
    try {
      return dispatch(msg);
    } catch (err) {
      // A line of an unexpected shape must never break the stream, but it is not lost silently.
      return [failedLine(err, msg)];
    }
  };

  // Reports the failure once per type/subtype and returns the error row for it. Never throws.
  function failedLine(err, msg) {
    const type = typeof msg.type === 'string' ? msg.type : '?';
    const tag = typeof msg.subtype === 'string' ? `${type}/${msg.subtype}` : type;
    if (!reported.has(tag)) {
      reported.add(tag);
      try { if (onError) onError(err, msg); } catch { /* the reporter must not break the stream either */ }
    }
    return activity.errorRow(err, msg, tag);
  }
}

module.exports = { createStreamTranslator, failureLogLine };
