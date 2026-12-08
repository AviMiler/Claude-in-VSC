// Output-style picker (PLAN.md M-4): the styles the CLI reports in `initialize`, a QuickPick to choose one,
// and a restart with `--settings {"outputStyle": ...}` and `--resume`, like the model switch. Per conversation, in memory only.
const vscode = require('vscode');

const DEFAULT_STYLE = 'default';

// The CLI's `available_output_styles`: strings or objects ({name|value|id, description?}).
// Returns [{name, description}] without empty, invalid or duplicate entries.
function parseStyles(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const entry of list) {
    const isObj = entry && typeof entry === 'object';
    const raw = isObj ? [entry.name, entry.value, entry.id].find((v) => typeof v === 'string' && v.trim()) : entry;
    if (typeof raw !== 'string' || !raw.trim()) continue;
    const name = raw.trim();
    if (seen.has(name)) continue;
    seen.add(name);
    const description = isObj && typeof entry.description === 'string' && entry.description.trim() ? entry.description.trim() : '';
    out.push({ name, description });
  }
  return out;
}

// The name as shown to the user: 'default' is "ברירת מחדל".
function styleLabel(name) {
  return !name || name === DEFAULT_STYLE ? 'ברירת מחדל' : String(name);
}

// The "/" menu entry's description; `current` is the style the CLI reports (null before initialize).
function menuDescription(current) {
  return current ? `סגנון התשובות: ${styleLabel(current)} (פקודה של התוסף)` : 'סגנון התשובות (פקודה של התוסף)';
}

// The style in force: the one chosen here (the restart's initialize may not have arrived yet), else what the CLI reported.
function currentStyle(conv) {
  return conv.outputStyle || (conv.initInfo && conv.initInfo.output_style) || null;
}

// After initialize (also after every restart): the label of the "/" menu follows what the CLI reports.
function postStyleInfo(conv, info) {
  const current = (info && typeof info.output_style === 'string' && info.output_style) || null;
  conv.post({ type: 'outputStyle', current, description: menuDescription(current) });
}

// Switches the style; returns true when something changed. Only between turns.
function applyStyle(conv, name) {
  if (conv.busy) {
    conv.post({ type: 'notice', text: 'לא ניתן להחליף סגנון תשובות בזמן ש-Claude עובד. נסו שוב בסיום התור.' });
    return false;
  }
  if (name === currentStyle(conv)) return false;
  conv.services.logger.info('output-style', `${currentStyle(conv)} -> ${name}, restart=${Boolean(conv.proc)}`);
  conv.outputStyle = name;
  if (conv.proc) {
    const resume = conv.sessionId || undefined;
    conv.killProcess();
    conv.startProcess({ resume });
  }
  conv.post({ type: 'notice', text: `סגנון התשובות הוחלף ל-${styleLabel(name)}. השיחה ממשיכה.` });
  return true;
}

// `/output-style [name]`: a listed name (case-insensitive) switches directly; otherwise the QuickPick.
async function runOutputStyle(conv, arg = '') {
  const styles = parseStyles(conv.initInfo && conv.initInfo.available_output_styles);
  if (!styles.length) {
    conv.post({ type: 'notice', text: 'רשימת סגנונות התשובות עוד לא התקבלה מ-Claude Code. נסו שוב בעוד רגע.' });
    return;
  }
  const wanted = String(arg || '').trim().toLowerCase();
  const direct = wanted && styles.find((s) => s.name.toLowerCase() === wanted || styleLabel(s.name) === arg.trim());
  if (direct) {
    if (conv.disposed) return;
    applyStyle(conv, direct.name);
    return;
  }
  const current = currentStyle(conv);
  const items = styles.map((s) => ({
    label: styleLabel(s.name),
    description: s.name === current ? 'נוכחי' : undefined,
    detail: s.description || undefined,
    name: s.name,
  }));
  const pick = await vscode.window.showQuickPick(items, { placeHolder: 'בחרו סגנון תשובות ל-Claude בשיחה הזו' });
  if (!pick || conv.disposed) return;
  applyStyle(conv, pick.name); // busy is checked again here: the turn may have started while the picker was open
}

module.exports = { parseStyles, styleLabel, menuDescription, currentStyle, postStyleInfo, applyStyle, runOutputStyle };
