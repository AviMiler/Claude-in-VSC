// Per-block review (R-1) against a stubbed `vscode`: the decision is sent only when the last block is decided,
// the buttons (comment-thread links, thread commands, CodeLens, title commands) change the right blocks, and
// closing, cancelling or disposing ends the review. R-2: the proposed side is editable; the first edit puts the review in
// "edited" mode (threads hidden, three top buttons), "approve my version" sends the user's text.
const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');

// ---- vscode stub: only what block-review.js and block-comments.js use ----
const registered = {}; // command id -> handler
const contextValues = {}; // setContext key -> last value
const threads = []; // every comment thread ever created (with .disposed)
const infos = []; // showInformationMessage texts
let lensProvider = null;
let activeTab;
const groupTabs = [];
const tabEvents = [];
const editorEvents = [];
const docEvents = []; // onDidChangeTextDocument handlers
const infoWarnings = []; // showWarningMessage texts
const errors = []; // showErrorMessage texts
const docSaves = []; // texts saved through TextDocument.save()
let saveFails = false; // the quiet-save command rejects
const executed = []; // every executeCommand id (setContext included)
let lensSelector = null;
const stubEmitter = (list) => ({
  event: (h) => { list.push(h); return { dispose() { list.splice(list.indexOf(h), 1); } }; },
  fire: (e) => [...list].forEach((h) => h(e)),
});
const tabs = stubEmitter(tabEvents);
const editors = stubEmitter(editorEvents);
const docChanges = stubEmitter(docEvents);

class EventEmitter {
  constructor() { this.handlers = []; this.event = (h) => { this.handlers.push(h); return { dispose() {} }; }; }
  fire(e) { this.handlers.forEach((h) => h(e)); }
  dispose() {}
}
class Range { constructor(sl, sc, el, ec) { this.start = { line: sl, character: sc }; this.end = { line: el, character: ec }; } }
class CodeLens { constructor(range, command) { this.range = range; this.command = command; } }
class MarkdownString {
  constructor(value, supportThemeIcons) { this.value = value || ''; this.supportThemeIcons = supportThemeIcons; this.isTrusted = false; }
  appendMarkdown(s) { this.value += s; return this; }
}
class TabInputTextDiff { constructor(original, modified) { this.original = original; this.modified = modified; } }

const vscodeStub = {
  EventEmitter, Range, CodeLens, MarkdownString, TabInputTextDiff,
  CommentThreadCollapsibleState: { Collapsed: 0, Expanded: 1 },
  CommentMode: { Editing: 0, Preview: 1 },
  commands: {
    registerCommand: (id, fn) => { registered[id] = fn; return { dispose() {} }; },
    executeCommand: async (id, ...args) => {
      executed.push(id);
      if (id === SAVE && saveFails) throw new Error('save command failed');
      if (id === 'setContext') contextValues[args[0]] = args[1];
    },
  },
  comments: {
    createCommentController: (id) => {
      controllerIds.push(id);
      return {
        createCommentThread(uri, range, comments) {
          const t = { uri, range, comments, canReply: true, dispose() { t.disposed = true; } };
          threads.push(t);
          return t;
        },
        dispose() {},
      };
    },
  },
  languages: { registerCodeLensProvider: (sel, provider) => { lensSelector = sel; lensProvider = provider; return { dispose() {} }; } },
  workspace: { textDocuments: [], onDidChangeTextDocument: docChanges.event },
  window: {
    activeTextEditor: undefined,
    showInformationMessage: async (m) => { infos.push(m); },
    showWarningMessage: async (m) => { infoWarnings.push(m); },
    showErrorMessage: async (m) => { errors.push(m); },
    onDidChangeActiveTextEditor: editors.event,
    tabGroups: {
      get all() { return [{ tabs: groupTabs }]; },
      get activeTabGroup() { return { activeTab }; },
      onDidChangeTabs: tabs.event,
      async close(tab) {
        groupTabs.splice(groupTabs.indexOf(tab), 1);
        activeTab = groupTabs[groupTabs.length - 1];
        tabs.fire({ opened: [], closed: [tab], changed: [] });
        return true;
      },
    },
  },
};
const resolveFilename = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  return request === 'vscode' ? 'vscode-stub' : resolveFilename.call(this, request, ...rest);
};
require.cache['vscode-stub'] = { id: 'vscode-stub', filename: 'vscode-stub', loaded: true, exports: vscodeStub };
const { createBlockReview } = require('../src/diff/block-review');
const SAVE = 'workbench.action.files.saveWithoutFormatting';

// ---- fixtures and helpers ----
const KEY = 'claude-local:blockReviewActive';
const EDITED_KEY = 'claude-local:blockReviewEdited';
const tick = () => new Promise((r) => setImmediate(r));
let current = null;
let shown = 0;
let gate = null; // when set, diffView.show waits for it after opening the tab
const controllerIds = [];

const editTexts = new Map(); // path -> text of the in-memory edit documents
const showArgs = []; // every diffView.show call
// Opens a diff tab like the real diff view: left /N/before/a.js (claude-local-diff), right /N/after/a.js
// (claude-local-edit, kept in editDocs).
const diffView = {
  editDocs: {
    read: (uri) => editTexts.get(uri.path),
    remove: (uri) => { editTexts.delete(uri.path); },
  },
  async show(args) {
    showArgs.push(args);
    shown += 1;
    const leftUri = { scheme: 'claude-local-diff', path: `/${shown}/before/a.js` };
    const rightUri = { scheme: 'claude-local-edit', path: `/${shown}/after/a.js` };
    editTexts.set(rightUri.path, args.right);
    activeTab = { input: new TabInputTextDiff(leftUri, rightUri) };
    groupTabs.push(activeTab);
    tabs.fire({ opened: [activeTab], closed: [], changed: [] });
    if (gate) await gate;
    return { leftUri, rightUri };
  },
};

// Three separate one-line changes: b->B, d->D, f->F (blocks 0, 1, 2 at new lines 1, 3, 5).
const SEVEN = 'a\nb\nc\nd\ne\nf\ng';
const THREE_CHANGES = 'a\nB\nc\nD\ne\nF\ng';
// `n` separate one-line changes in a 2n-line file.
function manyChanges(n) {
  const before = Array.from({ length: 2 * n }, (_, j) => `l${j}`);
  const after = before.map((l, j) => (j % 2 === 0 ? `L${j}` : l));
  return { fileText: before.join('\n'), content: after.join('\n') };
}

// Starts a review on the current instance. `input` overrides the default Write input; `gated` holds the
// diff view open (out.release() lets it finish) to simulate a cancel that arrives while the tab is opening.
async function begin({ key = 'req1', tool = 'Write', fileText = SEVEN, content = THREE_CHANGES, input, gated = false, readDisk, noReadDisk = false } = {}) {
  const inp = input || { file_path: '/p/a.js', content };
  const out = { input: inp, settled: false, result: undefined };
  if (gated) gate = new Promise((resolve) => { out.release = () => { gate = null; resolve(); }; });
  out.promise = current.review({ key, tool, input: inp, fileText, filePath: '/p/a.js', readDisk: noReadDisk ? undefined : readDisk || (() => fileText) }).then((v) => { out.settled = true; out.result = v; return v; });
  await tick();
  out.right = { scheme: 'claude-local-edit', path: `/${shown}/after/a.js` };
  out.left = { scheme: 'claude-local-diff', path: `/${shown}/before/a.js` };
  return out;
}
// A fresh instance and a clean stub, then one review.
async function start(opts = {}) {
  if (current) current.dispose();
  Object.keys(contextValues).forEach((k) => delete contextValues[k]);
  threads.length = 0;
  infos.length = 0;
  infoWarnings.length = 0;
  errors.length = 0;
  docSaves.length = 0;
  saveFails = false;
  executed.length = 0;
  showArgs.length = 0;
  editTexts.clear();
  vscodeStub.workspace.textDocuments = [];
  groupTabs.length = 0;
  activeTab = undefined;
  gate = null;
  vscodeStub.window.activeTextEditor = undefined;
  current = createBlockReview(diffView);
  return begin(opts);
}
const threadsOf = (s) => live().filter((t) => t.uri.path === s.right.path);
const cursorAt = (uri, line) => { vscodeStub.window.activeTextEditor = { document: { uri }, selection: { active: { line } } }; };
const run = async (command, ...args) => { await registered[`claude-local.blockReview.${command}`](...args); await tick(); };
const live = () => threads.filter((t) => !t.disposed);
// The markdown buttons of a thread: [{command, args}] in the body of its comment.
function links(thread) {
  const body = thread.comments[0].body;
  return [...body.value.matchAll(/\(command:([\w.-]+)\?([^)]+)\)/g)].map((m) => ({ command: m[1], args: JSON.parse(decodeURIComponent(m[2])), body }));
}
async function clickLink(thread, accept) {
  const link = links(thread).find((l) => l.args[2] === accept);
  assert.ok(link.body.isTrusted.enabledCommands.includes(link.command), 'the link command is allowed in the trusted markdown');
  await registered[link.command](...link.args);
  await tick();
}

// ---- tests ----
test('the decision is sent only after the last block is decided, with the kept blocks merged', async () => {
  const s = await start();
  await run('decide', 1, 0, true);
  await run('decide', 1, 1, false);
  assert.strictEqual(s.settled, false);
  await run('decide', 1, 2, true);
  assert.strictEqual(s.settled, true);
  assert.strictEqual(s.result.behavior, 'allow');
  assert.strictEqual(s.result.updatedInput.content, 'a\nB\nc\nd\ne\nF\ng');
  assert.deepStrictEqual(s.result.partial, { kept: 2, total: 3 });
});

test('a block decided twice keeps the last choice', async () => {
  const s = await start();
  await run('decide', 1, 0, true);
  await run('decide', 1, 0, false);
  await run('decide', 1, 1, true);
  await run('decide', 1, 2, true);
  assert.strictEqual(s.result.updatedInput.content, 'a\nb\nc\nD\ne\nF\ng');
});

test('accept all keeps earlier rejections, decides the rest and sends', async () => {
  const s = await start();
  await run('decide', 1, 1, false);
  await run('acceptAll', s.right);
  assert.strictEqual(s.result.updatedInput.content, 'a\nB\nc\nd\ne\nF\ng');
  assert.deepStrictEqual(s.result.partial, { kept: 2, total: 3 });
});

test('reject all keeps earlier acceptances, decides the rest and sends', async () => {
  const s = await start();
  await run('decide', 1, 0, true);
  await run('rejectAll', s.right);
  assert.strictEqual(s.result.updatedInput.content, 'a\nB\nc\nd\ne\nf\ng');
  assert.deepStrictEqual(s.result.partial, { kept: 1, total: 3 });
});

test('reject all with nothing accepted denies; accept all with nothing rejected allows the original input', async () => {
  const denied = await start();
  await run('rejectAll', denied.right);
  assert.strictEqual(denied.result.behavior, 'deny');
  assert.strictEqual(denied.result.partial, undefined);
  const allowed = await start();
  await run('acceptAll', allowed.right);
  assert.strictEqual(allowed.result.behavior, 'allow');
  assert.strictEqual(allowed.result.updatedInput, allowed.input);
  assert.strictEqual(allowed.result.partial, undefined);
});

test('the title buttons also work when VS Code passes the original (left) document', async () => {
  const s = await start();
  await run('acceptAll', s.left);
  assert.strictEqual(s.result.behavior, 'allow');
});

test('without an argument the commands act on the review in the active tab', async () => {
  const s = await start();
  await run('rejectAll');
  assert.strictEqual(s.result.behavior, 'deny');
});

test('cancel ends the review with null and closes the diff tab', async () => {
  const s = await start();
  await run('decide', 1, 0, true);
  await run('cancel', s.right);
  assert.strictEqual(s.result, null);
  assert.strictEqual(groupTabs.length, 0);
  assert.strictEqual(live().length, 0);
});

test('cancel(key) from the conversation ends the review with null and leaves the tab open', async () => {
  const s = await start();
  current.cancel('req1');
  await tick();
  assert.strictEqual(s.result, null);
  assert.strictEqual(groupTabs.length, 1);
  assert.strictEqual(live().length, 0);
});

test('cancel(key) for another request leaves the review running', async () => {
  const s = await start();
  current.cancel('other');
  await tick();
  assert.strictEqual(s.settled, false);
  assert.strictEqual(live().length, 3);
});

test('closing the review tab while blocks are pending ends the review with null', async () => {
  const s = await start();
  await vscodeStub.window.tabGroups.close(groupTabs[0]);
  await tick();
  assert.strictEqual(s.settled, true);
  assert.strictEqual(s.result, null);
  assert.strictEqual(live().length, 0);
});

test('closing a different tab does not end the review', async () => {
  const s = await start();
  const other = { input: { uri: { path: '/x.js' } } };
  groupTabs.push(other);
  await vscodeStub.window.tabGroups.close(other);
  await tick();
  assert.strictEqual(s.settled, false);
});

test('finishing closes the diff tab and clears the context key', async () => {
  const s = await start();
  assert.strictEqual(contextValues[KEY], true);
  await run('acceptAll', s.right);
  assert.strictEqual(groupTabs.length, 0);
  assert.strictEqual(contextValues[KEY], false);
});

test('the context key is false while another diff tab is active', async () => {
  await start();
  const other = { input: new TabInputTextDiff({ path: '/9/before/b.js' }, { path: '/9/after/b.js' }) };
  groupTabs.push(other);
  activeTab = other;
  tabs.fire({ opened: [other], closed: [], changed: [] });
  assert.strictEqual(contextValues[KEY], false);
});

test('no block to review: null at once and no diff opens', async () => {
  const before = shown;
  const s = await start({ fileText: SEVEN, content: SEVEN });
  assert.strictEqual(s.result, null);
  assert.strictEqual(shown, before);
});

test('dispose ends open reviews with null', async () => {
  const s = await start();
  current.dispose();
  await tick();
  assert.strictEqual(s.result, null);
  assert.strictEqual(live().length, 0);
  current = null;
});

test('one comment thread per block, on the proposed document, starting pending', async () => {
  const s = await start();
  const t = live();
  assert.strictEqual(t.length, 3);
  assert.ok(t.every((x) => x.uri.path === s.right.path && x.contextValue === 'pending' && x.canReply === false));
  assert.deepStrictEqual(t.map((x) => x.range.start.line), [1, 3, 5]);
  assert.ok(t[1].label.includes('2/3'));
});

test('a markdown button in the thread decides its block and the thread shows the new state', async () => {
  const s = await start();
  const [t0, t1] = live();
  const pendingLabel = t1.label;
  await clickLink(t1, false);
  assert.strictEqual(t1.contextValue, 'rejected');
  assert.notStrictEqual(t1.label, pendingLabel);
  assert.strictEqual(t0.contextValue, 'pending');
  assert.strictEqual(s.settled, false);
  await clickLink(t1, true);
  assert.strictEqual(t1.contextValue, 'accepted');
});

test('the thread title commands accept and reject the block of the thread they receive', async () => {
  const s = await start();
  const [t0, t1, t2] = live();
  await run('acceptThread', t0);
  await run('rejectThread', t1);
  assert.deepStrictEqual([t0.contextValue, t1.contextValue, t2.contextValue], ['accepted', 'rejected', 'pending']);
  await run('acceptThread', t2);
  assert.strictEqual(s.result.updatedInput.content, 'a\nB\nc\nd\ne\nF\ng');
});

test('a thread command for a thread of another review is ignored', async () => {
  const s = await start();
  await run('acceptThread', { not: 'ours' });
  assert.strictEqual(s.settled, false);
  assert.ok(live().every((t) => t.contextValue === 'pending'));
});

test('accept at cursor decides the block under the cursor on the proposed side', async () => {
  const s = await start();
  vscodeStub.window.activeTextEditor = { document: { uri: s.right }, selection: { active: { line: 3 } } };
  await run('acceptAtCursor');
  assert.deepStrictEqual(live().map((t) => t.contextValue), ['pending', 'accepted', 'pending']);
});

test('reject at cursor works from the original (left) side too, by old line numbers', async () => {
  const s = await start();
  vscodeStub.window.activeTextEditor = { document: { uri: s.left }, selection: { active: { line: 5 } } };
  await run('rejectAtCursor');
  assert.deepStrictEqual(live().map((t) => t.contextValue), ['pending', 'pending', 'rejected']);
});

test('a cursor outside every change decides nothing and tells the user', async () => {
  const s = await start();
  vscodeStub.window.activeTextEditor = { document: { uri: s.right }, selection: { active: { line: 2 } } };
  await run('acceptAtCursor');
  assert.strictEqual(infos.length, 1);
  assert.ok(live().every((t) => t.contextValue === 'pending'));
});

test('above 100 blocks there are no threads, but the buttons in the editor title still work', async () => {
  const s = await start(manyChanges(101));
  assert.strictEqual(live().length, 0);
  await run('rejectAll', s.right);
  assert.strictEqual(s.result.behavior, 'deny');
});

test('exactly 100 blocks still get a thread each', async () => {
  await start(manyChanges(100));
  assert.strictEqual(live().length, 100);
});

test('CodeLens: no lenses for other documents; per block a status and two buttons, three buttons on top', async () => {
  const s = await start();
  assert.deepStrictEqual(lensProvider.provideCodeLenses({ uri: { path: '/other.js' }, lineCount: 7 }), []);
  const lenses = lensProvider.provideCodeLenses({ uri: s.right, lineCount: 7 });
  assert.strictEqual(lenses.length, 3 + 3 * 3);
  const rejectBlock1 = lenses.find((l) => l.command.command === 'claude-local.blockReview.decide' && l.command.arguments[1] === 1 && l.command.arguments[2] === false);
  await registered[rejectBlock1.command.command](...rejectBlock1.command.arguments);
  assert.strictEqual(live()[1].contextValue, 'rejected');
});

test('CodeLens refreshes when a block is decided', async () => {
  const s = await start();
  let fired = 0;
  lensProvider.onDidChangeCodeLenses(() => { fired += 1; });
  await run('decide', 1, 0, true);
  assert.ok(fired >= 1);
  assert.strictEqual(s.settled, false);
});

// ---- Edit with a line offset: the reviewed text starts at line 9 of a 20-line file ----
const TWENTY = Array.from({ length: 20 }, (_, j) => `l${j}`).join('\n');
const EDIT = { file_path: '/p/a.js', old_string: 'l9\nl10\nl11\nl12\nl13', new_string: 'l9\nA\nl11\nB\nl13' }; // blocks at lines 10 and 12
const stateLenses = (s) => lensProvider.provideCodeLenses({ uri: s.right, lineCount: 20 }).filter((l) => l.command.command === '');

test('Edit review: threads and CodeLens sit on the absolute lines of the file, not of the edited snippet', async () => {
  const s = await start({ tool: 'Edit', input: EDIT, fileText: TWENTY });
  assert.deepStrictEqual(threadsOf(s).map((t) => t.range.start.line), [10, 12]);
  assert.deepStrictEqual(stateLenses(s).map((l) => l.range.start.line), [10, 12]);
});

test('Edit review: accept at cursor takes the absolute line; the snippet-relative lines decide nothing', async () => {
  const s = await start({ tool: 'Edit', input: EDIT, fileText: TWENTY });
  for (const relative of [1, 3]) {
    cursorAt(s.right, relative);
    await run('acceptAtCursor');
  }
  assert.strictEqual(infos.length, 2);
  assert.deepStrictEqual(threadsOf(s).map((t) => t.contextValue), ['pending', 'pending']);
  cursorAt(s.right, 10);
  await run('acceptAtCursor');
  assert.deepStrictEqual(threadsOf(s).map((t) => t.contextValue), ['accepted', 'pending']);
});

test('Edit review: a partial decision rewrites new_string and keeps the rest of the input', async () => {
  const s = await start({ tool: 'Edit', input: EDIT, fileText: TWENTY });
  await run('decide', 1, 0, true);
  await run('decide', 1, 1, false);
  assert.strictEqual(s.result.updatedInput.new_string, 'l9\nA\nl11\nl12\nl13');
  assert.strictEqual(s.result.updatedInput.old_string, EDIT.old_string);
  assert.deepStrictEqual(s.result.partial, { kept: 1, total: 2 });
});

// ---- insertion and deletion blocks: block 0 inserts "NEW" (new line 1), block 1 deletes "e" (old line 4, before new line 5) ----
const INS_DEL = { fileText: 'a\nb\nc\nd\ne\nf', content: 'a\nNEW\nb\nc\nd\nf' };

test('insertion and deletion blocks: cursor commands on the proposed side', async () => {
  const s = await start(INS_DEL);
  cursorAt(s.right, 1);
  await run('acceptAtCursor');
  assert.deepStrictEqual(threadsOf(s).map((t) => t.contextValue), ['accepted', 'pending']);
  cursorAt(s.right, 5);
  await run('rejectAtCursor');
  assert.strictEqual(s.result.updatedInput.content, 'a\nNEW\nb\nc\nd\ne\nf');
});

test('insertion and deletion blocks: cursor commands on the original side', async () => {
  const s = await start(INS_DEL);
  cursorAt(s.left, 4); // the deleted line "e"
  await run('rejectAtCursor');
  assert.deepStrictEqual(threadsOf(s).map((t) => t.contextValue), ['pending', 'rejected']);
  cursorAt(s.left, 1); // where "NEW" is inserted
  await run('acceptAtCursor');
  assert.strictEqual(s.result.updatedInput.content, 'a\nNEW\nb\nc\nd\ne\nf');
});

// ---- two reviews at once ----
test('two reviews at once: a decision in one leaves the other untouched', async () => {
  const a = await start();
  const b = await begin({ key: 'req2' });
  await run('decide', 1, 0, true);
  assert.deepStrictEqual(threadsOf(a).map((t) => t.contextValue), ['accepted', 'pending', 'pending']);
  assert.deepStrictEqual(threadsOf(b).map((t) => t.contextValue), ['pending', 'pending', 'pending']);
});

test('two reviews at once: accept all without an argument ends only the active tab review, the other keeps its left document', async () => {
  const a = await start();
  const b = await begin({ key: 'req2' });
  await run('acceptAll');
  assert.strictEqual(b.settled, true);
  assert.strictEqual(a.settled, false);
  await run('acceptAll', a.left);
  assert.strictEqual(a.settled, true);
});

// ---- commands that arrive late or at the wrong place ----
test('commands arriving after the review ended do nothing and do not throw', async () => {
  const s = await start();
  const staleThread = live()[0];
  await run('acceptAll', s.right);
  const result = s.result;
  await run('decide', 1, 0, false);
  await run('acceptAll', s.left);
  await run('rejectAll', s.right);
  await run('cancel', s.right);
  await run('acceptThread', staleThread);
  assert.strictEqual(s.result, result);
  assert.strictEqual(result.behavior, 'allow');
});

test('cursor commands with no active editor tell the user and decide nothing', async () => {
  const s = await start();
  await run('acceptAtCursor');
  await run('rejectAtCursor');
  assert.strictEqual(infos.length, 2);
  assert.ok(threadsOf(s).every((t) => t.contextValue === 'pending'));
});

test('cursor commands in a document that is not under review tell the user and decide nothing', async () => {
  const s = await start();
  cursorAt({ scheme: 'file', path: '/p/a.js' }, 1);
  await run('acceptAtCursor');
  assert.strictEqual(infos.length, 1);
  assert.ok(threadsOf(s).every((t) => t.contextValue === 'pending'));
  assert.strictEqual(s.settled, false);
});

// ---- the context key and tab moves ----
test('the context key turns false when the user closes the review tab', async () => {
  await start();
  assert.strictEqual(contextValues[KEY], true);
  await vscodeStub.window.tabGroups.close(groupTabs[0]);
  assert.strictEqual(contextValues[KEY], false);
});

test('the context key turns false when the conversation cancels the review (the tab stays open)', async () => {
  await start();
  current.cancel('req1');
  assert.strictEqual(groupTabs.length, 1);
  assert.strictEqual(contextValues[KEY], false);
});

test('moving the review tab to another group (closed + opened) does not end the review', async () => {
  const s = await start();
  const original = groupTabs[0];
  const moved = { input: original.input };
  groupTabs.splice(0, 1, moved);
  activeTab = moved;
  tabs.fire({ opened: [moved], closed: [original], changed: [] });
  await tick();
  assert.strictEqual(s.settled, false);
  assert.strictEqual(threadsOf(s).length, 3);
  assert.strictEqual(contextValues[KEY], true);
  await vscodeStub.window.tabGroups.close(moved);
  await tick();
  assert.strictEqual(s.result, null);
});

// ---- cancel while the diff is still opening ----
test('cancel(key) while the diff tab is still opening: null, no threads, the tab is left open', async () => {
  const s = await start({ gated: true });
  current.cancel('req1');
  s.release();
  await tick();
  assert.strictEqual(s.settled, true);
  assert.strictEqual(s.result, null);
  assert.strictEqual(threads.length, 0);
  assert.strictEqual(groupTabs.length, 1);
  assert.notStrictEqual(contextValues[KEY], true);
});

test('cancel(key) for another request while the diff tab is opening does not stop the review', async () => {
  const s = await start({ gated: true });
  current.cancel('other');
  s.release();
  await tick();
  assert.strictEqual(s.settled, false);
  assert.strictEqual(threads.length, 3);
});

test('dispose while the diff tab is still opening: null and no threads', async () => {
  const s = await start({ gated: true });
  current.dispose();
  s.release();
  await tick();
  assert.strictEqual(s.result, null);
  assert.strictEqual(threads.length, 0);
  current = null;
});

// ---- more than 100 blocks ----
test('above 100 blocks a message says why there are no per-block buttons; up to 100 there is none', async () => {
  await start(manyChanges(101));
  assert.strictEqual(infos.length, 1);
  assert.ok(infos[0].includes('100'));
  await start(manyChanges(100));
  assert.strictEqual(infos.length, 0);
});

// ---- CodeLens top buttons and state lens ----
test('CodeLens top buttons run accept all, reject all and cancel for this review', async () => {
  const s = await start();
  const top = lensProvider.provideCodeLenses({ uri: s.right, lineCount: 7 }).filter((l) => l.range.start.line === 0);
  assert.deepStrictEqual(top.map((l) => [l.command.command.split('.').pop(), l.command.arguments]), [['acceptAll', [1]], ['rejectAll', [1]], ['cancel', [1]]]);
  const cancel = top[2].command;
  await registered[cancel.command](...cancel.arguments);
  assert.strictEqual(await s.promise, null);
});

test('CodeLens state lens changes with each decision', async () => {
  const s = await start();
  const title = () => lensProvider.provideCodeLenses({ uri: s.right, lineCount: 7 }).filter((l) => l.command.command === '')[1].command.title;
  const pending = title();
  await run('decide', 1, 1, true);
  const accepted = title();
  await run('decide', 1, 1, false);
  const rejected = title();
  assert.strictEqual(new Set([pending, accepted, rejected]).size, 3);
});

// ---- manifest: package.json and the code agree ----
test('manifest: contributed blockReview commands have handlers and the menus use the context key, controller id and states the code sets', async () => {
  const pkg = require('../package.json');
  const { SCHEME } = require('../src/diff/diff-view');
  const s = await start();
  const mine = (items) => items.filter((i) => (i.command || i).startsWith('claude-local.blockReview.'));
  for (const c of mine(pkg.contributes.commands.map((x) => x.command))) assert.strictEqual(typeof registered[c], 'function', c);
  const [contextKey] = Object.keys(contextValues);
  const titleMenu = mine(pkg.contributes.menus['editor/title']);
  assert.ok(titleMenu.length > 0);
  for (const m of titleMenu) assert.ok(m.when.includes(contextKey) && m.when.includes(`resourceScheme == ${SCHEME}`), m.command);
  const threadMenu = pkg.contributes.menus['comments/commentThread/title'];
  for (const m of threadMenu) assert.ok(m.when.includes(`commentController == ${controllerIds[controllerIds.length - 1]}`), m.command);
  const [t0, t1] = threadsOf(s);
  await run('acceptThread', t0);
  await run('rejectThread', t1);
  const whenOf = (command) => threadMenu.find((m) => m.command === command).when;
  assert.ok(whenOf('claude-local.blockReview.acceptThread').includes(`commentThread != ${t0.contextValue}`));
  assert.ok(whenOf('claude-local.blockReview.rejectThread').includes(`commentThread != ${t1.contextValue}`));
});

test('a failing UI cleanup does not stop the decision from reaching the conversation', async () => {
  const s = await start();
  let failed = false; // fails once, so the disposal of the next test's review does not trip over it
  live()[0].dispose = () => { if (!failed) { failed = true; throw new Error('cleanup failed'); } };
  await assert.rejects(run('acceptAll', s.right), /cleanup failed/);
  assert.strictEqual(s.settled, true);
  assert.strictEqual(s.result.behavior, 'allow');
  assert.strictEqual(groupTabs.length, 0);
});

// ---- R-2: the user edits the proposed side before approving ----
const { mock } = test;
const EDITED = 'a\nB\nc\nD\ne\nF\ng!'; // THREE_CHANGES plus a user edit
const saves = () => executed.filter((id) => id === SAVE).length;
const lensCommands = (s) => lensProvider.provideCodeLenses({ uri: s.right, lineCount: 7 }).map((l) => l.command.command.split('.').pop());
// The user types: the right document is open in the editor with `text` (active unless `active` is false).
// Returns the document; `dirty`: it has unsaved changes; `saveError`: its save() rejects.
function type(s, text, { active = true, dirty = true, saveError = false } = {}) {
  const doc = {
    uri: s.right,
    isDirty: dirty,
    getText: () => text,
    save: async () => {
      docSaves.push(text);
      if (saveError) throw new Error('save failed');
      doc.isDirty = false;
      return true;
    },
  };
  vscodeStub.workspace.textDocuments = [doc];
  if (active) cursorAt(s.right, 0);
  docChanges.fire({ document: doc, contentChanges: [{}] });
  return doc;
}
const activate = (doc) => { vscodeStub.window.activeTextEditor = { document: doc, selection: { active: { line: 0 } } }; editors.fire(vscodeStub.window.activeTextEditor); };
const withTimers = (fn) => async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    await fn();
  } finally {
    mock.timers.reset();
  }
};

test('the review opens an editable right side and puts its CodeLens on that document', async () => {
  await start();
  const call = showArgs[showArgs.length - 1];
  assert.strictEqual(call.editable, true);
  assert.strictEqual(call.left, SEVEN);
  assert.strictEqual(call.right, THREE_CHANGES);
  assert.deepStrictEqual(lensSelector, { scheme: 'claude-local-edit' });
});

test('the first edit hides the block threads, shows three top buttons and sets the edited key', async () => {
  const s = await start();
  assert.strictEqual(contextValues[EDITED_KEY], false);
  type(s, EDITED);
  await tick();
  assert.strictEqual(live().length, 0);
  assert.strictEqual(contextValues[EDITED_KEY], true);
  assert.strictEqual(contextValues[KEY], true);
  assert.deepStrictEqual(lensCommands(s), ['acceptMine', 'rejectAll', 'cancel']);
});

test('the edited-mode CodeLens "approve my version" sends the user\'s text for this review', async () => {
  const s = await start();
  type(s, EDITED);
  const mine = lensProvider.provideCodeLenses({ uri: s.right, lineCount: 7 })[0].command;
  await registered[mine.command](...mine.arguments);
  await tick();
  assert.strictEqual(s.result.updatedInput.content, EDITED);
});

test('a change event whose text still equals the proposal (other line endings only) does not enter edited mode', async () => {
  const s = await start();
  type(s, THREE_CHANGES.replace(/\n/g, '\r\n'));
  await tick();
  assert.strictEqual(live().length, 3);
  assert.strictEqual(contextValues[EDITED_KEY], false);
});

test('undoing back to exactly the proposal restores the threads with their earlier block states', async () => {
  const s = await start();
  await run('decide', 1, 0, true);
  type(s, 'x');
  await tick();
  assert.strictEqual(live().length, 0);
  type(s, THREE_CHANGES);
  await tick();
  assert.deepStrictEqual(threadsOf(s).map((t) => t.contextValue), ['accepted', 'pending', 'pending']);
  assert.strictEqual(contextValues[EDITED_KEY], false);
  assert.strictEqual(lensCommands(s).length, 12);
});

test('in edited mode accept/reject at the cursor, accept all and a block button decide nothing and tell the user', async () => {
  const s = await start();
  type(s, EDITED);
  cursorAt(s.right, 1);
  await run('acceptAtCursor');
  await run('rejectAtCursor');
  await run('acceptAll', s.right);
  await run('decide', 1, 0, true);
  assert.strictEqual(infos.length, 4);
  assert.strictEqual(s.settled, false);
  type(s, THREE_CHANGES); // back to the proposal: nothing was decided meanwhile
  await tick();
  assert.deepStrictEqual(threadsOf(s).map((t) => t.contextValue), ['pending', 'pending', 'pending']);
});

test('reject all in edited mode denies, even when a block was accepted before the edit', async () => {
  const s = await start();
  await run('decide', 1, 0, true);
  type(s, EDITED);
  await run('rejectAll', s.right);
  assert.strictEqual(s.result.behavior, 'deny');
  assert.strictEqual(s.result.partial, undefined);
  assert.strictEqual(groupTabs.length, 0);
});

test('approve my version: a Write sends the user\'s text as content and is marked edited', async () => {
  const s = await start();
  type(s, EDITED);
  await run('acceptMine', s.right);
  assert.strictEqual(s.result.behavior, 'allow');
  assert.strictEqual(s.result.edited, true);
  assert.strictEqual(s.result.partial, undefined);
  assert.deepStrictEqual(s.result.updatedInput, { file_path: '/p/a.js', content: EDITED });
  assert.strictEqual(groupTabs.length, 0);
  assert.strictEqual(contextValues[EDITED_KEY], false);
});

test('approve my version: an Edit sends an old_string/new_string pair computed against the file on disk', async () => {
  const s = await start({ tool: 'Edit', input: EDIT, fileText: TWENTY });
  const lines = TWENTY.split('\n');
  lines.splice(9, 5, 'l9', 'A', 'l11', 'B', 'l13'); // Claude's proposal
  type(s, lines.map((l) => (l === 'l17' ? 'L17' : l)).join('\n')); // plus an edit outside its old_string
  await run('acceptMine', s.right);
  assert.deepStrictEqual(s.result.updatedInput, {
    file_path: '/p/a.js',
    old_string: 'l10\nl11\nl12\nl13\nl14\nl15\nl16\nl17',
    new_string: 'A\nl11\nB\nl13\nl14\nl15\nl16\nL17',
  });
  assert.strictEqual(s.result.edited, true);
});

test('approve my version when the review is not edited (palette): nothing is sent, the user is told', async () => {
  const s = await start();
  await run('acceptMine', s.right);
  assert.strictEqual(s.settled, false);
  assert.strictEqual(infos.length, 1);
  assert.match(infos[0], /[\u0590-\u05FF]/);
  assert.strictEqual(groupTabs.length, 1);
});

test('approve my version after the edit was undone back to the proposal is not a decision either', async () => {
  const s = await start();
  type(s, EDITED);
  type(s, THREE_CHANGES);
  await run('acceptMine', s.right);
  assert.strictEqual(s.settled, false);
  assert.strictEqual(infos.length, 1);
});

test('approve my version after the user edited back to the current file content denies with an English message', async () => {
  const s = await start();
  type(s, SEVEN);
  await run('acceptMine', s.right);
  assert.strictEqual(s.result.behavior, 'deny');
  assert.match(s.result.message, /^[\x20-\x7E]+$/);
});

test('approve my version when the file changed on disk: a warning, nothing is sent, the review stays open and can be retried', async () => {
  let disk = SEVEN;
  const s = await start({ readDisk: () => disk });
  type(s, EDITED);
  disk = 'changed elsewhere';
  await run('acceptMine', s.right);
  assert.strictEqual(infoWarnings.length, 1);
  assert.match(infoWarnings[0], /[\u0590-\u05FF]/);
  assert.strictEqual(s.settled, false);
  assert.strictEqual(groupTabs.length, 1);
  assert.strictEqual(contextValues[KEY], true);
  disk = SEVEN;
  await run('acceptMine', s.right);
  assert.strictEqual(s.result.updatedInput.content, EDITED);
  assert.strictEqual(infoWarnings.length, 1);
});

test('the user\'s text is read from the open document, else from the in-memory file', async () => {
  const s = await start();
  type(s, 'unsaved text');
  vscodeStub.workspace.textDocuments = []; // the document is no longer open
  editTexts.set(s.right.path, 'saved text');
  await run('acceptMine', s.right);
  assert.strictEqual(s.result.updatedInput.content, 'saved text');
  const open = await start();
  editTexts.set(open.right.path, 'saved text');
  type(open, 'unsaved text');
  await run('acceptMine', open.right);
  assert.strictEqual(open.result.updatedInput.content, 'unsaved text');
});

test('the in-memory file of the review is removed when the review ends', async () => {
  const done = await start();
  assert.strictEqual(editTexts.has(done.right.path), true);
  await run('acceptAll', done.right);
  assert.strictEqual(editTexts.has(done.right.path), false);
  const cancelled = await start();
  current.cancel('req1');
  assert.strictEqual(editTexts.has(cancelled.right.path), false);
});

test('quiet save: 250 ms after the last edit of the active review document it saves without formatting', withTimers(async () => {
  const s = await start();
  type(s, 'x1');
  mock.timers.tick(200);
  type(s, 'x2');
  mock.timers.tick(249);
  assert.strictEqual(saves(), 0);
  mock.timers.tick(1);
  assert.strictEqual(saves(), 1);
}));

test('quiet save: nothing is saved when another document is the active editor, or none is', withTimers(async () => {
  const s = await start();
  cursorAt({ scheme: 'file', path: '/p/a.js' }, 0);
  type(s, 'x1', { active: false });
  mock.timers.tick(300);
  vscodeStub.window.activeTextEditor = undefined;
  type(s, 'x2', { active: false });
  mock.timers.tick(300);
  assert.strictEqual(saves(), 0);
}));

test('quiet save: a change in another document is ignored (no edited mode, no save)', withTimers(async () => {
  const s = await start();
  const other = { uri: { scheme: 'file', path: '/p/a.js' }, getText: () => 'zzz' };
  cursorAt(other.uri, 0);
  docChanges.fire({ document: other, contentChanges: [{}] });
  mock.timers.tick(300);
  assert.strictEqual(saves(), 0);
  assert.strictEqual(live().length, 3);
  assert.strictEqual(contextValues[EDITED_KEY], false);
  assert.strictEqual(s.settled, false);
}));

test('quiet save: a pending save is dropped when the review is cancelled or disposed', withTimers(async () => {
  const a = await start();
  type(a, 'x1');
  await run('cancel', a.right);
  mock.timers.tick(300);
  assert.strictEqual(saves(), 0);
  const b = await start();
  type(b, 'x2');
  current.dispose();
  mock.timers.tick(300);
  assert.strictEqual(saves(), 0);
  current = null;
}));

test('the edited key is false while another diff tab is active', async () => {
  const s = await start();
  type(s, EDITED);
  await tick();
  assert.strictEqual(contextValues[EDITED_KEY], true);
  const other = { input: new TabInputTextDiff({ path: '/9/before/b.js' }, { path: '/9/after/b.js' }) };
  groupTabs.push(other);
  activeTab = other;
  tabs.fire({ opened: [other], closed: [], changed: [] });
  assert.strictEqual(contextValues[EDITED_KEY], false);
});

test('manifest: "approve my version" is contributed, shown only while edited, and replaces accept all in the title', async () => {
  const pkg = require('../package.json');
  const { EDIT_SCHEME } = require('../src/diff/edit-doc');
  const { SCHEME } = require('../src/diff/diff-view');
  await start();
  assert.ok(Object.keys(contextValues).includes(EDITED_KEY), 'the code sets the edited key');
  assert.strictEqual(typeof registered['claude-local.blockReview.acceptMine'], 'function');
  assert.ok(pkg.contributes.commands.some((c) => c.command === 'claude-local.blockReview.acceptMine'));
  const title = (command) => pkg.contributes.menus['editor/title'].find((m) => m.command === command);
  const palette = (command) => pkg.contributes.menus.commandPalette.find((m) => m.command === command);
  for (const m of pkg.contributes.menus['editor/title'].filter((i) => i.command.startsWith('claude-local.blockReview.'))) {
    assert.ok(m.when.includes(`resourceScheme == ${SCHEME}`) && m.when.includes(`resourceScheme == ${EDIT_SCHEME}`), m.command);
  }
  assert.ok(title('claude-local.blockReview.acceptMine').when.includes(EDITED_KEY));
  assert.ok(!title('claude-local.blockReview.acceptMine').when.includes(`!${EDITED_KEY}`));
  assert.ok(title('claude-local.blockReview.acceptAll').when.includes(`!${EDITED_KEY}`));
  assert.ok(!title('claude-local.blockReview.rejectAll').when.includes(EDITED_KEY));
  assert.strictEqual(title('claude-local.blockReview.acceptMine').group, 'navigation');
  assert.ok(palette('claude-local.blockReview.acceptMine').when.includes(EDITED_KEY));
});

// ---- R-2 fix pass ----
test('finishing with an unsaved review document saves it first, so closing the tab never asks', async () => {
  const s = await start();
  type(s, EDITED);
  await run('rejectAll', s.right);
  assert.deepStrictEqual(docSaves, [EDITED]);
  assert.strictEqual(s.result.behavior, 'deny');
  assert.strictEqual(groupTabs.length, 0);
});

test('finishing with a document that is already saved does not save again', async () => {
  const s = await start();
  type(s, EDITED, { dirty: false });
  await run('rejectAll', s.right);
  assert.deepStrictEqual(docSaves, []);
  assert.strictEqual(s.settled, true);
});

test('a failing save on finish is ignored: the decision still goes out and the tab closes', async () => {
  const s = await start();
  type(s, EDITED, { saveError: true });
  await run('acceptMine', s.right);
  assert.strictEqual(s.result.updatedInput.content, EDITED);
  assert.strictEqual(groupTabs.length, 0);
});

test('cancelling an edited review also saves the unsaved document before the tab is closed', async () => {
  const s = await start();
  type(s, EDITED);
  await run('cancel', s.right);
  assert.deepStrictEqual(docSaves, [EDITED]);
  assert.strictEqual(s.result, null);
});

test('a second command while the first decision is still saving does not finish the review twice', async () => {
  const s = await start();
  type(s, EDITED);
  let results = 0;
  s.promise.then(() => { results += 1; });
  await Promise.all([registered['claude-local.blockReview.rejectAll'](s.right), registered['claude-local.blockReview.cancel'](s.right)]);
  await tick();
  assert.strictEqual(results, 1);
  assert.strictEqual(s.result.behavior, 'deny');
  assert.strictEqual(docSaves.length, 1);
});

test('quiet save skipped because the document was not active is retried when it becomes active again and is still dirty', withTimers(async () => {
  const s = await start();
  cursorAt({ scheme: 'file', path: '/p/a.js' }, 0);
  const doc = type(s, 'x1', { active: false });
  mock.timers.tick(250);
  assert.strictEqual(saves(), 0);
  activate(doc);
  mock.timers.tick(249);
  assert.strictEqual(saves(), 0);
  mock.timers.tick(1);
  assert.strictEqual(saves(), 1);
}));

test('a skipped quiet save is not retried when the document was cleaned meanwhile, and a done one is not repeated', withTimers(async () => {
  const s = await start();
  cursorAt({ scheme: 'file', path: '/p/a.js' }, 0);
  const doc = type(s, 'x1', { active: false });
  mock.timers.tick(250);
  doc.isDirty = false;
  activate(doc);
  mock.timers.tick(300);
  assert.strictEqual(saves(), 0);
  const t = await start();
  const d2 = type(t, 'y1');
  mock.timers.tick(250);
  assert.strictEqual(saves(), 1);
  activate(d2);
  mock.timers.tick(300);
  assert.strictEqual(saves(), 1);
}));

test('a rejecting save command leaves no unhandled rejection and the review stays usable', withTimers(async () => {
  const unhandled = [];
  const onUnhandled = (e) => unhandled.push(e);
  process.on('unhandledRejection', onUnhandled);
  try {
    const s = await start();
    saveFails = true;
    type(s, 'x1');
    mock.timers.tick(250);
    await tick();
    await tick();
    assert.strictEqual(saves(), 1);
    assert.deepStrictEqual(unhandled, []);
    saveFails = false;
    type(s, EDITED);
    mock.timers.tick(250);
    assert.strictEqual(saves(), 2);
    await run('acceptMine', s.right);
    assert.strictEqual(s.result.updatedInput.content, EDITED);
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
}));

test('approve my version when the disk read fails: a Hebrew error, nothing is sent, the review stays open and can be retried', async () => {
  let broken = true;
  const s = await start({ readDisk: () => { if (broken) throw new Error('EACCES'); return SEVEN; } });
  type(s, EDITED);
  await run('acceptMine', s.right);
  assert.strictEqual(errors.length, 1);
  assert.match(errors[0], /[\u0590-\u05FF]/);
  assert.ok(errors[0].includes('EACCES'));
  assert.strictEqual(s.settled, false);
  assert.strictEqual(groupTabs.length, 1);
  broken = false;
  await run('acceptMine', s.right);
  assert.strictEqual(s.result.updatedInput.content, EDITED);
});

test('approve my version when neither the open document nor the in-memory file exists: an error, nothing is sent', async () => {
  const s = await start();
  type(s, EDITED);
  vscodeStub.workspace.textDocuments = [];
  editTexts.delete(s.right.path);
  await run('acceptMine', s.right);
  assert.strictEqual(errors.length, 1);
  assert.strictEqual(s.settled, false);
});

test('a failing thread cleanup on the first edit still sets the edited key and the edited CodeLens', async () => {
  const s = await start();
  let failed = false;
  live()[0].dispose = () => { if (!failed) { failed = true; throw new Error('cleanup failed'); } };
  assert.throws(() => type(s, EDITED), /cleanup failed/);
  assert.strictEqual(contextValues[EDITED_KEY], true);
  assert.deepStrictEqual(lensCommands(s), ['acceptMine', 'rejectAll', 'cancel']);
});

test('cancelling an edited review ends it with null, clears the edited key and removes the in-memory file', async () => {
  const s = await start();
  type(s, EDITED);
  await run('cancel', s.right);
  assert.strictEqual(s.result, null);
  assert.strictEqual(contextValues[EDITED_KEY], false);
  assert.strictEqual(editTexts.has(s.right.path), false);
});

test('closing the tab of an edited review ends it with null, clears the edited key and removes the in-memory file', async () => {
  const s = await start();
  type(s, EDITED);
  await tick();
  assert.strictEqual(contextValues[EDITED_KEY], true);
  await vscodeStub.window.tabGroups.close(groupTabs[0]);
  await tick();
  assert.strictEqual(s.result, null);
  assert.strictEqual(contextValues[EDITED_KEY], false);
  assert.strictEqual(editTexts.has(s.right.path), false);
});

test('review() without readDisk takes the file text it was opened with as the disk text', async () => {
  const s = await start({ noReadDisk: true });
  type(s, EDITED);
  await run('acceptMine', s.right);
  assert.strictEqual(s.result.updatedInput.content, EDITED);
});
