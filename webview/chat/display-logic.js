// Pure logic of the display settings: waiting words, message time stamps, speaker labels, tool elapsed time and result details.
// Loaded as a plain script in the webview (CL.displayLogic) and required by the node tests.
(function (root) {
  const SPEAKERS = { user: 'אתה', assistant: 'Claude' };

  // A custom, non-empty list replaces the extension's words; `rand` is injectable for tests.
  function pickVerb(defaults, custom, rand = Math.random) {
    const list = Array.isArray(custom) && custom.length ? custom : defaults;
    return list[Math.min(list.length - 1, Math.floor(rand() * list.length))];
  }

  function formatTime(ms) {
    const d = new Date(ms);
    const two = (n) => String(n).padStart(2, '0');
    return `${two(d.getHours())}:${two(d.getMinutes())}`;
  }

  function speakerLabel(kind) {
    return SPEAKERS[kind] || '';
  }

  // The text of a message heading: the speaker, plus the time when known.
  function headingText(kind, ms) {
    const label = speakerLabel(kind);
    return typeof ms === 'number' ? `${label} · ${formatTime(ms)}` : label;
  }

  // A user message longer than `limit` lines (long lines count as wrapped at about 80 characters) is collapsed; 0 turns it off.
  function shouldCollapse(text, limit) {
    if (!(limit > 0)) return false;
    const lines = String(text).split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 80)), 0);
    return lines > limit;
  }

  // Elapsed time of a running tool: "7 שנ׳", or "2:05 דק׳" from a minute on; '' for a bad value.
  function elapsedText(seconds) {
    if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return '';
    const whole = Math.round(seconds);
    if (whole < 60) return `${whole} שנ׳`;
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')} דק׳`;
  }

  // The extra facts of a result event shown in its expandable part: [{label, value}] (cost is never shown).
  function resultDetails(ev) {
    if (!ev) return [];
    const out = [];
    if (typeof ev.numTurns === 'number') out.push({ label: 'סבבים', value: String(ev.numTurns) });
    if (ev.subtype && ev.subtype !== 'success') out.push({ label: 'סוג סיום', value: String(ev.subtype) });
    if (Array.isArray(ev.permissionDenials) && ev.permissionDenials.length) out.push({ label: 'כלים שנדחו', value: ev.permissionDenials.join(', ') });
    return out;
  }

  const api = { SPEAKERS, pickVerb, formatTime, speakerLabel, headingText, shouldCollapse, elapsedText, resultDetails };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.CL = root.CL || {}).displayLogic = api;
})(typeof window !== 'undefined' ? window : globalThis);
