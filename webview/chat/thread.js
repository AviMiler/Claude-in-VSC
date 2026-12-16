// Renders UI events (see src/panels/event-translator.js) into the thread.
(function () {
  const { el, post } = CL;

  const itemsEl = document.getElementById('items');
  const emptyEl = document.getElementById('empty');
  const threadEl = document.getElementById('thread');

  let turn = null;          // the current assistant turn container
  let turnTexts = [];       // its text blocks, for the copy button
  const blocks = new Map(); // key -> {node, body, type, text, raf}
  const tools = new Map();  // toolUseId -> {node, name, input, result}

  function showEmpty(on) {
    emptyEl.hidden = !on;
  }

  function nearBottom() {
    return threadEl.scrollHeight - threadEl.scrollTop - threadEl.clientHeight < 60;
  }

  function scrollToBottom() {
    threadEl.scrollTop = threadEl.scrollHeight;
  }

  // Queued ("ממתין") bubbles stay last; everything else is inserted before the first of them.
  function place(node) {
    const firstQueued = itemsEl.querySelector('.msg-queued');
    if (firstQueued) itemsEl.insertBefore(node, firstQueued);
    else itemsEl.append(node);
  }

  function addCard(node) {
    endTurn();
    place(node);
    showEmpty(false);
  }

  function addQueued(item, onCancel) {
    const node = el('div', { class: 'msg-queued', 'data-queue-id': String(item.id) },
      el('span', { class: 'queued-badge', text: 'ממתין' }),
      el('span', { class: 'queued-text', dir: 'auto', text: item.text || `[תמונות: ${(item.images || []).length}]` }),
      el('button', { class: 'queued-cancel', type: 'button', title: 'ביטול', 'aria-label': 'ביטול ההודעה הממתינה', text: '✕', onclick: onCancel }));
    itemsEl.append(node);
    showEmpty(false);
  }

  function removeQueued(id) {
    const node = itemsEl.querySelector(`.msg-queued[data-queue-id="${id}"]`);
    if (node) node.remove();
  }

  function clearQueued() {
    itemsEl.querySelectorAll('.msg-queued').forEach((n) => n.remove());
  }

  function currentTurn() {
    if (!turn) {
      turn = el('div', { class: 'turn' });
      place(turn);
      showEmpty(false);
    }
    return turn;
  }

  // Closing an answer adds a copy button for all its text blocks.
  function endTurn() {
    if (turn && turnTexts.length) {
      const btn = el('button', { class: 'copy-answer', type: 'button', title: 'העתקת התשובה', 'aria-label': 'העתקת התשובה', text: 'העתקה' });
      const text = turnTexts.map((b) => b.text).join('\n\n');
      btn.addEventListener('click', () => {
        navigator.clipboard.writeText(text).then(() => {
          btn.textContent = 'הועתק';
          setTimeout(() => { btn.textContent = 'העתקה'; }, 1400);
        });
      });
      turn.append(el('div', { class: 'turn-actions' }, btn));
    }
    turn = null;
    turnTexts = [];
  }

  function addUser(text) {
    endTurn();
    const limit = CL.display ? CL.display.collapseLines() : 0;
    if (CL.displayLogic.shouldCollapse(text, limit)) {
      // Display only: the text sent to the CLI and the saved transcript stay whole.
      const body = el('span', { class: 'msg-text', text });
      body.style.setProperty('--cl-collapse-lines', String(limit));
      const toggle = el('button', { class: 'collapse-toggle', type: 'button', 'aria-expanded': 'false', text: 'הצג עוד' });
      const box = el('div', { class: 'msg-user collapsible collapsed', dir: 'auto' }, body, toggle);
      toggle.addEventListener('click', () => {
        const collapsed = box.classList.toggle('collapsed');
        toggle.textContent = collapsed ? 'הצג עוד' : 'כווץ';
        toggle.setAttribute('aria-expanded', String(!collapsed));
      });
      place(box);
    } else place(el('div', { class: 'msg-user', dir: 'auto', text }));
    showEmpty(false);
  }

  // --- text & thinking blocks ---------------------------------------------------------------

  function renderBlock(b) {
    b.raf = 0;
    if (b.type === 'text') CL.markdown.render(b.body, b.text);
    else b.body.textContent = b.text;
  }

  function createBlock(key, type) {
    let node;
    let body;
    if (type === 'thinking') {
      body = el('div', { class: 'thinking-body', dir: 'auto' });
      node = el('div', { class: 'tl tl-thinking' },
        el('details', { class: 'thinking' }, el('summary', { text: 'חשיבה' }), body));
    } else {
      body = el('div', { class: 'md', dir: 'auto' });
      node = el('div', { class: 'tl tl-text' }, body);
    }
    currentTurn().append(node);
    const b = { node, body, type, text: '', raf: 0 };
    blocks.set(key, b);
    if (type === 'text') turnTexts.push(b);
    return b;
  }

  function onDelta(ev) {
    const b = blocks.get(ev.key) || createBlock(ev.key, ev.blockType);
    b.text += ev.text || '';
    if (!b.raf) b.raf = requestAnimationFrame(() => renderBlock(b));
  }

  function onBlock(ev) {
    let b = blocks.get(ev.key);
    if (!b) {
      if (!ev.text) return; // redacted thinking or an empty text block
      b = createBlock(ev.key, ev.blockType);
    }
    if (ev.text || !b.text) b.text = ev.text;
    if (b.raf) cancelAnimationFrame(b.raf);
    renderBlock(b);
    if (b.type === 'thinking' && !b.text) b.node.remove();
  }

  // --- tool rows ------------------------------------------------------------------------------

  function renderTool(t) {
    let s;
    try {
      s = CL.tools.summary(t.name, t.input);
    } catch (e) {
      if (t.final) throw e;
      return; // a half-streamed input of an unexpected shape: the final input draws the row
    }
    t.summaryEl.textContent = s.text;
    t.openBtn.hidden = !s.path;
    t.path = s.path;
    t.line = s.line;
    if (t.node.classList.contains('open')) {
      t.bodyEl.replaceChildren(...CL.tools.body(t.name, t.input, t.result, t.final ? undefined : t.partialJson));
    }
  }

  // Elapsed time of a running tool (CLI `tool_progress`); hidden with the other activity rows when the setting is off.
  function setElapsed(t, seconds) {
    const text = CL.displayLogic.elapsedText(seconds);
    t.elapsedEl.textContent = text;
    t.elapsedEl.hidden = !text;
  }

  function setToolState(t, state) {
    t.node.classList.remove('running', 'ok', 'err', 'denied');
    t.node.classList.add(state);
  }

  // "Go to file" glyph for the open button: a page with an arrow out of it.
  function openIcon() {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = '<path d="M9 2h5v5M14 2 7.5 8.5M12 9.5V13a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>';
    return svg;
  }

  function onTool(ev) {
    let t = tools.get(ev.id);
    if (!t) {
      const summaryEl = el('span', { class: 'tool-summary', dir: 'auto' });
      const bodyEl = el('div', { class: 'tool-body' });
      const elapsedEl = el('span', { class: 'tool-elapsed act-only', hidden: true });
      const head = el('button', { class: 'tool-head', type: 'button' },
        el('span', { class: 'tool-name', text: CL.tools.displayName(ev.name) }),
        summaryEl,
        elapsedEl,
        el('span', { class: 'tool-toggle', text: '▾' }));
      // A sibling of the head (never nested in it): the editor moves only on this click.
      const openBtn = el('button', { class: 'tool-open', type: 'button', title: 'פתיחה בעורך', 'aria-label': 'פתיחה בעורך', hidden: true }, openIcon());
      // Bash only: moves the running command to the background (the CLI request background_tasks).
      const bgBtn = ev.name === 'Bash'
        ? el('button', { class: 'tool-bg', type: 'button', text: 'לרקע', title: 'הרצה ברקע: Claude ימשיך בלי לחכות לפקודה' })
        : null;
      const node = el('div', { class: `tl tl-tool running${ev.name === 'TodoWrite' ? ' tl-todo' : ''}` }, el('div', { class: 'tool-line' }, head, bgBtn, openBtn), bodyEl);
      t = { node, summaryEl, bodyEl, elapsedEl, openBtn, navCard: null, final: false, partialJson: undefined, name: ev.name, input: ev.input || {}, result: null };
      head.addEventListener('click', () => {
        node.classList.toggle('open');
        renderTool(t);
      });
      openBtn.addEventListener('click', () => {
        if (t.path) post({ type: 'openFile', path: t.path, line: t.line });
      });
      if (bgBtn) {
        bgBtn.addEventListener('click', () => {
          bgBtn.disabled = true;
          bgBtn.textContent = 'מועבר לרקע…';
          post({ type: 'backgroundTool', toolUseId: ev.id });
        });
      }
      tools.set(ev.id, t);
      currentTurn().append(node);
    }
    if (ev.final) {
      t.input = ev.input || {};
      t.final = true;
      t.partialJson = undefined;
    } else if (!t.final && (ev.partialJson || Object.keys(ev.input || {}).length) && CL.display && CL.display.showAllActivity()) {
      // A redrawn running tool already holds the input streamed so far (replay-log.js folds `toolInput` into it).
      t.input = ev.input || {};
      t.partialJson = ev.partialJson;
    }
    if (ev.elapsedSeconds !== undefined) setElapsed(t, ev.elapsedSeconds);
    // A command that was started in the background has nothing left to move.
    if (ev.final && t.input.run_in_background === true) t.node.querySelector('.tool-bg')?.remove();
    renderTool(t);
  }

  function onToolResult(ev) {
    const t = tools.get(ev.toolUseId);
    if (!t) return;
    t.result = { text: ev.text || '', isError: ev.isError };
    setToolState(t, ev.isError ? 'err' : 'ok');
    renderTool(t);
    // Navigation tools: a card of clickable locations under the row (nav-results.js).
    if (t.navCard) t.navCard.remove();
    t.navCard = ev.isError ? null : CL.navResults.render(t.name, t.input, t.result.text);
    if (t.navCard) t.node.append(t.navCard);
  }

  // --- results & errors -------------------------------------------------------------------------

  function formatResult(ev) {
    const parts = [];
    if (typeof ev.durationMs === 'number') parts.push(`${(ev.durationMs / 1000).toFixed(1)} שנ׳`);
    if (ev.inputTokens || ev.outputTokens) {
      const k = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n || 0));
      parts.push(`תור: קלט ${k(ev.inputTokens)} · פלט ${k(ev.outputTokens)}`);
    }
    return parts.join(' · ');
  }

  // "נסה שוב": only when this view sent something (not for replayed history).
  function retryButton() {
    if (!CL.composer || !CL.composer.canRetry() || (CL.display && CL.display.isReplaying())) return null;
    return el('button', { class: 'info-card-btn retry-btn', type: 'button', text: 'נסה שוב', onclick: () => CL.composer.retry() });
  }

  function addError(text) {
    currentTurn().append(el('div', { class: 'tl tl-error' }, el('div', { class: 'error-box', dir: 'auto', text }), retryButton()));
  }

  // An activity row goes into the running turn; with none, it stands in the thread on its own, so it
  // never opens an empty turn (heading, spacing, the welcome text) while the setting hides it.
  function addActivity(ev) {
    const node = CL.activity.render(ev);
    if (turn) turn.append(node);
    else place(node);
  }

  // Input still being streamed (best effort): the row follows it, collapsed as before. Only while
  // the setting is on (off = the row looks as it always did); the final input replaces it.
  function onToolInput(ev) {
    const t = tools.get(ev.id);
    if (!t || t.final || !(CL.display && CL.display.showAllActivity())) return;
    t.input = ev.input || {};
    t.partialJson = ev.partialJson;
    renderTool(t);
  }

  function onToolProgress(ev) {
    const t = tools.get(ev.toolUseId);
    if (t) setElapsed(t, ev.elapsedSeconds);
  }

  function onResult(ev) {
    for (const t of tools.values()) if (t.node.classList.contains('running')) setToolState(t, 'denied');
    if (ev.isError && ev.errorText) addError(ev.errorText);
    const line = formatResult(ev);
    if (ev.interrupted) currentTurn().append(el('div', { class: 'result-line', text: `■ הופסק${line ? ` · ${line}` : ''}` }));
    else if (line && turn) turn.append(el('div', { class: `result-line${ev.isError ? ' err' : ''}`, text: `${ev.isError ? '✕' : '✓'} ${line}` }));
    // Turn count, how it ended and denied tools: an expandable part, hidden with the activity rows.
    const details = CL.displayLogic.resultDetails(ev);
    if (details.length && turn) turn.append(CL.activity.resultDetails(details));
    endTurn();
  }

  function addNode(node) {
    currentTurn().append(node);
  }

  // The row element of a tool call, for cards that attach to it (agent cards).
  function toolNode(id) {
    const t = tools.get(id);
    return t ? t.node : null;
  }

  function apply(events) {
    const stick = nearBottom();
    for (const ev of events) {
      switch (ev.kind) {
        case 'delta': onDelta(ev); break;
        case 'block': onBlock(ev); break;
        case 'tool': onTool(ev); break;
        case 'toolResult': onToolResult(ev); break;
        case 'toolInput': onToolInput(ev); break;
        case 'toolProgress': onToolProgress(ev); break;
        case 'activity': addActivity(ev); break;
        case 'user': addUser(ev.text); break;
        case 'result': onResult(ev); break;
        default: break;
      }
    }
    if (stick) requestAnimationFrame(scrollToBottom);
  }

  function reset() {
    itemsEl.replaceChildren();
    blocks.clear();
    tools.clear();
    endTurn();
    showEmpty(true);
  }

  // Code-block copy buttons and Markdown links, by delegation.
  itemsEl.addEventListener('click', (e) => {
    const copy = e.target.closest('[data-copy]');
    if (copy) {
      const code = copy.closest('.code-block').querySelector('pre').textContent;
      navigator.clipboard.writeText(code).then(() => {
        const label = copy.querySelector('span');
        label.textContent = 'הועתק';
        setTimeout(() => { label.textContent = 'העתקה'; }, 1400);
      });
      return;
    }
    const link = e.target.closest('a[data-link]');
    if (link) {
      e.preventDefault();
      post({ type: 'openLink', url: link.getAttribute('href') });
    }
  });

  // Middle-click would otherwise let VS Code open the link itself, bypassing the http(s) check.
  itemsEl.addEventListener('auxclick', (e) => {
    if (e.target.closest('a[data-link]')) e.preventDefault();
  });

  CL.thread = { retryButton, addCard, addQueued, removeQueued, clearQueued, apply, addUser, addError, addNode, toolNode, reset, scrollToBottom, endTurn };
})();
