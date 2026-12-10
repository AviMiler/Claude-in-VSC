// Renders the "activity" rows: what the CLI reports about its own process (session start, hooks,
// compaction, API retries, local command output, rate limits, unknown lines...). Built from UI
// events of src/panels/activity-events.js. Rows are collapsed; the claudeLocal.showAllActivity
// setting hides them with a body attribute (see display.js), never by not drawing them.
(function () {
  const { el } = CL;

  // [{label, value}] as LTR pairs (values are paths, names, numbers).
  function fieldsView(fields) {
    return el('div', { class: 'act-fields' }, fields.map((f) => el('div', { class: 'act-field' },
      el('span', { class: 'act-label', text: f.label }),
      el('bdi', { class: 'act-value', dir: 'ltr', text: f.value }))));
  }

  function bodyOf(ev) {
    const parts = [];
    if (Array.isArray(ev.fields) && ev.fields.length) parts.push(fieldsView(ev.fields));
    if (ev.text) parts.push(el('pre', { class: 'act-pre', dir: 'auto', text: ev.text }));
    if (ev.json) parts.push(el('pre', { class: 'act-pre act-json', dir: 'ltr', text: ev.json }));
    return parts;
  }

  // The head line: title, LTR tag chip, short preview. (ev) -> HTMLElement[]
  function headOf(ev) {
    return [
      el('span', { class: 'act-title', text: ev.title }),
      ev.tag ? el('bdi', { class: 'act-tag', dir: 'ltr', text: ev.tag }) : null,
      ev.preview ? el('bdi', { class: 'act-preview', dir: 'auto', text: ev.preview }) : null,
    ];
  }

  // One activity event -> its collapsed row. A row with nothing to expand is a plain line.
  function render(ev) {
    const cls = `tl tl-activity act-only act-${ev.variant || 'generic'}${ev.level ? ` act-${ev.level}` : ''}`;
    const body = bodyOf(ev);
    if (!body.length) return el('div', { class: cls }, el('div', { class: 'act-head' }, headOf(ev)));
    return el('div', { class: cls }, el('details', { class: 'act-details' },
      el('summary', { class: 'act-head' }, headOf(ev)),
      el('div', { class: 'act-body' }, body)));
  }

  // The expandable part under a result line: [{label, value}] of the turn's facts (display-logic.js).
  function resultDetails(fields) {
    return el('div', { class: 'tl tl-activity act-only act-result' }, el('details', { class: 'act-details' },
      el('summary', { class: 'act-head' }, el('span', { class: 'act-title', text: 'פרטי התור' }),
        el('bdi', { class: 'act-preview', dir: 'auto', text: fields.map((f) => `${f.label} ${f.value}`).join(' · ') })),
      el('div', { class: 'act-body' }, fieldsView(fields))));
  }

  CL.activity = { render, resultDetails };
})();
