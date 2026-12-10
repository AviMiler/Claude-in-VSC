// Dedicated Hebrew rows for the known `system` subtypes of CLI 2.1.246 that are not hooks, compaction,
// retries or local output (field names from @anthropic-ai/claude-agent-sdk 0.3.246 types). Pure, defensive.

const { str, isObj, fieldList, row, cut, preview } = require('./activity-helpers');

// Length of an array field as a string; '' when it is not an array. (v: unknown) -> string
function count(v) {
  return Array.isArray(v) ? String(v.length) : '';
}

// One "a: b" line per object entry of an array. (list: unknown, a: string, b: string) -> string
function pairLines(list, a, b) {
  return Array.isArray(list) ? list.filter(isObj).map((x) => `${str(x[a])}: ${str(x[b])}`).join('\n') : '';
}

// Row for a plain text body. (title, text, extra?) -> event
function notice(title, text, extra) {
  return row('notice', title, { text: cut(text), preview: preview(text), ...extra });
}

const BUILDERS = {
  informational: (m) => notice('הודעת CLI', str(m.content), { level: m.level === 'warning' ? 'warn' : undefined }),
  permission_denied: (m) => notice('הרשאה נדחתה', str(m.message), {
    tag: str(m.tool_name), fields: fieldList([['decision_reason', m.decision_reason]]), level: 'warn',
  }),
  notification: (m) => notice('התראה', str(m.text), { fields: fieldList([['priority', m.priority]]) }),
  model_refusal_fallback: (m) => notice('המודל סירב — מעבר למודל חלופי', str(m.content), {
    fields: fieldList([['original_model', m.original_model], ['fallback_model', m.fallback_model], ['direction', m.direction]]),
    level: 'warn',
  }),
  model_refusal_no_fallback: (m) => notice('המודל סירב', str(m.content), {
    fields: fieldList([['original_model', m.original_model]]), level: 'error',
  }),
  plugin_install: (m) => {
    const status = str(m.status);
    return notice('התקנת תוסף', str(m.error), {
      preview: [status, str(m.name)].filter(Boolean).join(' '), level: status === 'failed' ? 'error' : undefined,
    });
  },
  files_persisted: (m) => notice('קבצים נשמרו', pairLines(m.failed, 'filename', 'error'), {
    preview: undefined, fields: fieldList([['files', count(m.files)], ['failed', count(m.failed)]]),
  }),
  memory_recall: (m) => notice('שליפת זיכרון', Array.isArray(m.memories)
    ? m.memories.filter(isObj).map((x) => `${str(x.path)} (${str(x.scope)})`).join('\n') : '', {
    fields: fieldList([['mode', m.mode]]),
  }),
  mirror_error: (m) => notice('שגיאת שיקוף', str(m.error), { level: 'error' }),
  elicitation_complete: (m) => row('notice', 'בקשת MCP הושלמה', { fields: fieldList([['mcp_server_name', m.mcp_server_name]]) }),
  worker_shutting_down: (m) => notice('התהליך נסגר', str(m.reason), { level: 'warn' }),
  control_request_progress: (m) => row('notice', 'התקדמות בקשת בקרה', {
    fields: fieldList([['status', m.status], ['attempt', m.attempt], ['max_retries', m.max_retries]]),
    level: m.status === 'api_retry' ? 'warn' : undefined,
  }),
  commands_changed: (m) => row('notice', 'רשימת הפקודות עודכנה', { fields: fieldList([['commands', count(m.commands)]]) }),
};

// The dedicated row of a known subtype, or null when the subtype has none. (sub: string, msg: object) -> event | null
function dedicatedSystemRow(sub, msg) {
  return Object.prototype.hasOwnProperty.call(BUILDERS, sub) ? BUILDERS[sub](msg) : null;
}

module.exports = { dedicatedSystemRow };
