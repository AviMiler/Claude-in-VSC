// Builds the "activity" UI events: one-line rows for what the CLI reports about its own process
// (session start, compaction, hooks, API retries, local command output, rate limits, auth, tool
// summaries) and a generic row for any line nothing else shows. Pure: no vscode, never throws.
// Field names are read defensively (most are not verified against CLI 2.1.246, see spec.md).
//
// UI event: {kind:'activity', variant, title, preview?, tag?, fields?, text?, json?, level?}
//   variant  'session'|'compact'|'hook'|'retry'|'local'|'notice'|'rateLimit'|'auth'|'toolSummary'|'generic'
//   title    Hebrew one-line label; preview: short LTR-safe hint beside it; tag: LTR chip (type/subtype)
//   fields   [{label, value}] shown as LTR pairs; text: free text (dir auto); json: pretty JSON (LTR)
//   level    'warn'|'error' tints the row; absent = neutral

const { isInjectedText, commandText } = require('../cli/content');

const TEXT_MAX = 20000;
const PREVIEW_MAX = 120;
const TASK_SUBTYPES = new Set(['task_started', 'task_progress', 'task_updated', 'task_notification', 'background_tasks_changed']);
const HOOK_TITLES = { hook_started: 'הוק התחיל', hook_progress: 'התקדמות הוק', hook_response: 'הוק הסתיים' };

// Scalar value as text; '' for anything else. (v: unknown) -> string
function str(v) {
  return typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : '';
}

function isObj(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

// First non-empty line, cut for the collapsed row. (text: string) -> string
function preview(text) {
  const line = String(text || '').split('\n').find((l) => l.trim()) || '';
  return line.length > PREVIEW_MAX ? `${line.slice(0, PREVIEW_MAX)}…` : line.trim();
}

// [[label, value]] -> [{label, value}] without the empty values.
function fieldList(pairs) {
  return pairs.map(([label, value]) => ({ label, value: str(value) })).filter((f) => f.value !== '');
}

// Every scalar member of an object as a field. (obj: unknown) -> [{label, value}]
function scalarFields(obj) {
  return isObj(obj) ? fieldList(Object.entries(obj)) : [];
}

// Builds the event, leaving out empty optional parts. (variant, title, extra?) -> event
function row(variant, title, extra) {
  const ev = { kind: 'activity', variant, title };
  for (const [k, v] of Object.entries(extra || {})) {
    if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) continue;
    ev[k] = v;
  }
  return ev;
}

// Cuts long text at TEXT_MAX with a note of how much was left out. (text: string) -> string
function cut(text) {
  return text.length > TEXT_MAX ? `${text.slice(0, TEXT_MAX)}\n… (נחתך: ${text.length - TEXT_MAX} תווים)` : text;
}

// Pretty JSON of any value, cut like any long text. (v: unknown) -> string
function prettyJson(v) {
  let text;
  try { text = JSON.stringify(v, null, 2); } catch { text = undefined; }
  return typeof text === 'string' ? cut(text) : '(לא ניתן להציג)';
}

// The row for a line the translator itself failed on: the user sees that something was lost.
// (err: unknown, msg: object, tag: string) -> event
function errorRow(err, msg, tag) {
  return row('generic', 'שגיאה בעיבוד אירוע CLI', {
    tag,
    text: cut(err && typeof err.message === 'string' ? err.message : 'unknown error'),
    json: prettyJson(msg),
    level: 'error',
  });
}

// Fallback row for a line nothing else shows. (value: unknown, tag: string) -> event
function genericRow(value, tag) {
  return row('generic', 'אירוע CLI', { tag, json: prettyJson(value) });
}

// The `system/init` line as a collapsed "session start" row.
function initRow(msg) {
  const servers = Array.isArray(msg.mcp_servers)
    ? msg.mcp_servers.filter(isObj).map((s) => `${str(s.name) || '?'}${str(s.status) ? ` (${str(s.status)})` : ''}`)
    : [];
  const count = (v) => (Array.isArray(v) ? v.length : '');
  return row('session', 'התחלת סשן', {
    preview: [str(msg.model), str(msg.permissionMode)].filter(Boolean).join(' · '),
    fields: fieldList([
      ['model', msg.model], ['cwd', msg.cwd], ['permission mode', msg.permissionMode], ['version', msg.claude_code_version],
      ['tools', count(msg.tools)], ['mcp', servers.join(', ')], ['slash commands', count(msg.slash_commands)],
    ]),
  });
}

function hookRow(msg) {
  const parts = [['stdout', str(msg.stdout)], ['stderr', str(msg.stderr)]].filter(([, v]) => v.trim());
  const text = cut(parts.length ? parts.map(([k, v]) => `${k}:\n${v}`).join('\n\n') : str(msg.output));
  const failed = msg.outcome === 'error' || (typeof msg.exit_code === 'number' && msg.exit_code !== 0);
  return row('hook', HOOK_TITLES[msg.subtype], {
    tag: str(msg.hook_name) || str(msg.hook_event),
    fields: fieldList([['event', msg.hook_event], ['outcome', msg.outcome], ['exit code', msg.exit_code]]),
    text,
    level: failed ? 'error' : msg.outcome === 'cancelled' ? 'warn' : undefined,
  });
}

function retryRow(msg) {
  const err = isObj(msg.error) ? str(msg.error.message) : str(msg.error);
  const seconds = typeof msg.retry_delay_ms === 'number' ? `${Number((msg.retry_delay_ms / 1000).toFixed(1))} שנ׳` : '';
  const attempt = str(msg.attempt) ? `${str(msg.attempt)}${str(msg.max_retries) ? `/${str(msg.max_retries)}` : ''}` : '';
  return row('retry', 'ניסיון חוזר ל-API', {
    preview: [attempt, seconds, err].filter(Boolean).join(' · '),
    fields: fieldList([['attempt', msg.attempt], ['max retries', msg.max_retries], ['delay ms', msg.retry_delay_ms], ['status', msg.error_status], ['error', err]]),
    level: 'warn',
  });
}

function compactRow(msg) {
  const meta = isObj(msg.compact_metadata) ? msg.compact_metadata : msg;
  const trigger = str(meta.trigger);
  const tokens = str(meta.pre_tokens);
  return row('compact', 'כיווץ השיחה', {
    preview: [trigger, tokens].filter(Boolean).join(' · '),
    fields: fieldList([['trigger', trigger], ['pre_tokens', tokens]]),
  });
}

// A `system` line other than init/status. Returns [] for the lines other features own.
function systemRows(msg) {
  const sub = str(msg.subtype);
  if (TASK_SUBTYPES.has(sub)) return [];
  if (sub === 'compact_boundary') return [compactRow(msg)];
  if (HOOK_TITLES[sub]) return [hookRow(msg)];
  if (sub === 'api_retry') return [retryRow(msg)];
  if (sub === 'local_command_output') return [row('local', 'פלט פקודה מקומית', { text: cut(str(msg.content)), preview: preview(str(msg.content)) })];
  return [genericRow(msg, sub ? `system/${sub}` : 'system')];
}

// Top-level types that are rows of their own. Returns null for a type that is not one of them.
function topLevelRows(msg) {
  switch (msg.type) {
    case 'tool_use_summary': {
      const summary = str(msg.summary);
      const ids = Array.isArray(msg.preceding_tool_use_ids) ? msg.preceding_tool_use_ids.length : '';
      return [row('toolSummary', 'סיכום כלים', { text: cut(summary), preview: preview(summary), fields: fieldList([['tools', ids]]) })];
    }
    case 'rate_limit_event': {
      const info = isObj(msg.rate_limit_info) ? msg.rate_limit_info : {};
      const status = str(info.status);
      return [row('rateLimit', 'מגבלת קצב', {
        preview: status,
        fields: scalarFields(info),
        level: status && !/^allowed$/i.test(status) ? 'warn' : undefined,
      })];
    }
    case 'auth_status': {
      const error = str(msg.error);
      return [row('auth', 'אימות', {
        preview: error || (msg.isAuthenticating === true ? 'מאמת…' : ''),
        fields: fieldList([['authenticating', msg.isAuthenticating], ['error', error]]),
        text: cut(Array.isArray(msg.output) ? msg.output.map(str).filter(Boolean).join('\n') : str(msg.output)),
        level: error ? 'error' : undefined,
      })];
    }
    default:
      return null;
  }
}

// What a `user` line says beyond its tool results: local command output, the command's own name,
// the compaction summary and CLI-inserted (meta) text. The user's typed text and the injected
// editor context / reminders are never rows. (msg) -> events
function userRows(msg) {
  const content = msg.message && msg.message.content;
  const texts = typeof content === 'string' ? [content]
    : Array.isArray(content) ? content.filter((b) => isObj(b) && b.type === 'text' && typeof b.text === 'string').map((b) => b.text) : [];
  if (msg.isCompactSummary === true && texts.length) {
    const text = texts.join('\n\n');
    return [row('compact', 'סיכום הכיווץ', { text: cut(text), preview: preview(text) })];
  }
  const out = [];
  for (const text of texts) {
    const local = /^\s*<local-command-(stdout|stderr)>([\s\S]*?)(?:<\/local-command-\1>|$)/.exec(text);
    const command = commandText(text);
    if (local) {
      const body = local[2].trim();
      if (body) out.push(row('local', 'פלט פקודה מקומית', { text: cut(body), preview: preview(body), level: local[1] === 'stderr' ? 'error' : undefined }));
    } else if (!command && !isInjectedText(text) && msg.isMeta === true && text.trim()) {
      // A command's own echo (<command-name>) is not a row: it repeats the user's bubble.
      out.push(row('notice', 'הודעת CLI', { text: cut(text), preview: preview(text) }));
    }
  }
  return out;
}

module.exports = { initRow, systemRows, topLevelRows, userRows, genericRow, errorRow, str, isObj };
