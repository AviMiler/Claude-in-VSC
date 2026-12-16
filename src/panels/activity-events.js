// Builds the "activity" UI events: one-line rows for what the CLI reports about its own process
// (session start, compaction, hooks, API retries, local command output, rate limits, auth, tool
// summaries) and a generic row for any line nothing else shows. Pure: no vscode, never throws.
// Field names from @anthropic-ai/claude-agent-sdk 0.3.246 (claudeCodeVersion 2.1.246) types and the 2.1.246 binary;
// read defensively.
//
// UI event: {kind:'activity', variant, title, preview?, tag?, fields?, text?, json?, level?}
//   variant  'session'|'compact'|'hook'|'retry'|'local'|'notice'|'rateLimit'|'auth'|'toolSummary'|'generic'
//            ('notice' also carries the dedicated system rows of ./system-activity-rows.js, prompt_suggestion,
//            conversation_reset and the CLI's synthetic user text)
//   title    Hebrew one-line label; preview: short LTR-safe hint beside it; tag: LTR chip (type/subtype)
//   fields   [{label, value}] shown as LTR pairs; text: free text (dir auto); json: pretty JSON (LTR)
//   level    'warn'|'error' tints the row; absent = neutral

const { isInjectedText, commandText } = require('../cli/content');
const { str, isObj, preview, fieldList, row, cut, prettyJson } = require('./activity-helpers');
const { dedicatedSystemRow } = require('./system-activity-rows');

const TASK_SUBTYPES = new Set(['task_started', 'task_progress', 'task_updated', 'task_notification', 'background_tasks_changed']);
// Never a row: the thinking text is already streamed; session_state_changed is not enabled and would repeat the busy state.
const SILENT_SUBTYPES = new Set(['thinking_tokens', 'session_state_changed']);
const HOOK_TITLES = { hook_started: 'הוק התחיל', hook_progress: 'התקדמות הוק', hook_response: 'הוק הסתיים' };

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
  const err = str(msg.error);
  const seconds = typeof msg.retry_delay_ms === 'number' ? `${Number((msg.retry_delay_ms / 1000).toFixed(1))} שנ׳` : '';
  const attempt = str(msg.attempt) ? `${str(msg.attempt)}${str(msg.max_retries) ? `/${str(msg.max_retries)}` : ''}` : '';
  return row('retry', 'ניסיון חוזר ל-API', {
    preview: [attempt, seconds, err].filter(Boolean).join(' · '),
    fields: fieldList([['attempt', msg.attempt], ['max retries', msg.max_retries], ['delay ms', msg.retry_delay_ms], ['status', msg.error_status], ['error', err]]),
    level: 'warn',
  });
}

function compactRow(msg) {
  const meta = isObj(msg.compact_metadata) ? msg.compact_metadata : {};
  const trigger = str(meta.trigger);
  const tokens = str(meta.pre_tokens);
  return row('compact', 'כיווץ השיחה', {
    preview: [trigger, tokens].filter(Boolean).join(' · '),
    fields: fieldList([['trigger', trigger], ['pre_tokens', tokens], ['post_tokens', meta.post_tokens], ['duration_ms', meta.duration_ms]]),
  });
}

// A `system` line other than init/status. Returns [] for the lines other features own.
function systemRows(msg) {
  const sub = str(msg.subtype);
  if (TASK_SUBTYPES.has(sub) || SILENT_SUBTYPES.has(sub)) return [];
  if (sub === 'compact_boundary') return [compactRow(msg)];
  if (HOOK_TITLES[sub]) return [hookRow(msg)];
  if (sub === 'api_retry') return [retryRow(msg)];
  if (sub === 'local_command_output') return [row('local', 'פלט פקודה מקומית', { text: cut(str(msg.content)), preview: preview(str(msg.content)) })];
  const dedicated = dedicatedSystemRow(sub, msg);
  return [dedicated || genericRow(msg, sub ? `system/${sub}` : 'system')];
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
        fields: fieldList([['status', status], ['rateLimitType', info.rateLimitType], ['utilization', info.utilization],
          ['resetsAt', info.resetsAt], ['overageStatus', info.overageStatus]]),
        level: status === 'rejected' ? 'error' : status === 'allowed_warning' ? 'warn' : undefined,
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
    case 'prompt_suggestion': {
      const text = str(msg.suggestion);
      return [row('notice', 'הצעה להמשך', { text: cut(text), preview: preview(text) })];
    }
    case 'conversation_reset':
      return [row('notice', 'השיחה אופסה', { fields: fieldList([['new_conversation_id', msg.new_conversation_id]]) })];
    default:
      return null;
  }
}

// What a `user` line says beyond its tool results: local command output and the CLI's synthetic text
// (`isSynthetic`: meta text, transcript-only text and the compaction summary look the same on the stream). The user's typed text and the injected
// editor context / reminders are never rows. (msg) -> events
function userRows(msg) {
  const content = msg.message && msg.message.content;
  const texts = typeof content === 'string' ? [content]
    : Array.isArray(content) ? content.filter((b) => isObj(b) && b.type === 'text' && typeof b.text === 'string').map((b) => b.text) : [];
  const out = [];
  for (const text of texts) {
    const local = /^\s*<local-command-(stdout|stderr)>([\s\S]*?)(?:<\/local-command-\1>|$)/.exec(text);
    const command = commandText(text);
    if (local) {
      const body = local[2].trim();
      if (body) out.push(row('local', 'פלט פקודה מקומית', { text: cut(body), preview: preview(body), level: local[1] === 'stderr' ? 'error' : undefined }));
    } else if (!command && !isInjectedText(text) && msg.isSynthetic === true && text.trim()) {
      // A command's own echo (<command-name>) is not a row: it repeats the user's bubble.
      out.push(row('notice', 'הודעה פנימית של ה-CLI', { text: cut(text), preview: preview(text) }));
    }
  }
  return out;
}

module.exports = { initRow, systemRows, topLevelRows, userRows, genericRow, errorRow, str, isObj };
