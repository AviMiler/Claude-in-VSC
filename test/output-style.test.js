// Output-style picker: the pure parts, launch settings, terminal-only exemption and the restart against dev/fake-claude.js.
const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');
const path = require('path');

let nextPick = null;
let pickItems = null;
const vscodeStub = {
  workspace: { workspaceFolders: [{ uri: { fsPath: process.cwd() } }] },
  window: { showQuickPick: async (items) => { pickItems = items; return nextPick ? nextPick(items) : undefined; } },
};
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  return request === 'vscode' ? 'vscode-stub' : resolve.call(this, request, ...rest);
};
require.cache['vscode-stub'] = { id: 'vscode-stub', filename: 'vscode-stub', loaded: true, exports: vscodeStub };

const { Conversation } = require('../src/panels/conversation');
const { parseStyles, styleLabel, menuDescription } = require('../src/panels/output-style');
const { launchSettings } = require('../src/models/launch');
const { buildArgs } = require('../src/cli/args');
const prompt = require('../webview/chat/prompt-logic');
const { clearWindowCache } = require('../src/models/ollama');

test('parseStyles reads strings and objects, skips empty, invalid and duplicate entries', () => {
  assert.deepStrictEqual(parseStyles(['default', 'Concise']), [{ name: 'default', description: '' }, { name: 'Concise', description: '' }]);
  assert.deepStrictEqual(
    parseStyles([{ name: 'A', description: 'a desc' }, { value: 'B' }, { id: 'C' }, { name: '', value: 'D' }]),
    [{ name: 'A', description: 'a desc' }, { name: 'B', description: '' }, { name: 'C', description: '' }, { name: 'D', description: '' }],
  );
  assert.deepStrictEqual(parseStyles(['x', { name: 'x' }, ' x ', '', '  ', 5, null, {}, []]), [{ name: 'x', description: '' }]);
  assert.deepStrictEqual(parseStyles(null), []);
  assert.deepStrictEqual(parseStyles('default'), []);
});

test('styleLabel and the menu description', () => {
  assert.strictEqual(styleLabel('default'), 'ברירת מחדל');
  assert.strictEqual(styleLabel('Concise'), 'Concise');
  assert.strictEqual(menuDescription('Concise'), 'סגנון התשובות: Concise (פקודה של התוסף)');
  assert.strictEqual(menuDescription('default'), 'סגנון התשובות: ברירת מחדל (פקודה של התוסף)');
  assert.strictEqual(menuDescription(null), 'סגנון התשובות (פקודה של התוסף)');
});

test('launchSettings passes outputStyle only when a non-empty string; buildArgs carries it', () => {
  assert.strictEqual(launchSettings({ outputStyle: 'Concise' }).outputStyle, 'Concise');
  assert.strictEqual(launchSettings({ outputStyle: 'default' }).outputStyle, 'default');
  for (const v of [undefined, null, '', '  ']) assert.ok(!('outputStyle' in launchSettings({ outputStyle: v })), String(v));
  const args = buildArgs({ settings: launchSettings({ outputStyle: 'Concise' }) });
  assert.strictEqual(JSON.parse(args[args.indexOf('--settings') + 1]).outputStyle, 'Concise');
});

test('a local command name is never terminal-only', () => {
  assert.ok(prompt.isTerminalOnly('/output-style', { terminalOnly: ['output-style'] }));
  assert.ok(!prompt.isTerminalOnly('/output-style', { terminalOnly: ['output-style'] }, ['output-style']));
  assert.ok(!prompt.isTerminalOnly('/Output-Style x', { terminalOnly: ['output-style'] }, ['output-style']));
  assert.ok(prompt.isTerminalOnly('/doctor', {}, ['output-style']));
});

const FAKE_CMD = path.join(__dirname, '..', 'dev', 'fake-claude.cmd');
const FAKE_JS = path.join(__dirname, '..', 'dev', 'fake-claude.js');

function setup() {
  clearWindowCache();
  const posted = [];
  const webview = { onDidReceiveMessage: () => ({ dispose() {} }), postMessage: (m) => posted.push(m) };
  const claudePath = process.platform === 'win32' ? FAKE_CMD : FAKE_JS;
  const services = {
    logger: { info() {}, warn() {}, debug() {} },
    settings: { get: () => ({ claudePath, gatewayUrl: 'http://127.0.0.1:1', ollamaUrl: 'off', modelDenylist: [], explicitWindow: null }), onDidChange: () => ({ dispose() {} }) },
    registry: { findBySession: () => null },
  };
  const c = new Conversation({ webview, services });
  c.onReady();
  return { c, posted };
}

function until(pred, ms = 8000) {
  return new Promise((res, rej) => {
    const start = Date.now();
    const tick = () => (pred() ? res() : Date.now() - start > ms ? rej(new Error('timeout')) : setTimeout(tick, 25));
    tick();
  });
}

test('initialize posts the reported style; picking another one restarts with --resume and outputStyle', async () => {
  const { c, posted } = setup();
  try {
    await until(() => c.sessionId && c.initInfo);
    const info = posted.find((m) => m.type === 'outputStyle');
    assert.deepStrictEqual(info, { type: 'outputStyle', current: 'default', description: 'סגנון התשובות: ברירת מחדל (פקודה של התוסף)' });
    // A restart with no style chosen (as a model switch does) passes no outputStyle in --settings.
    c.killProcess();
    c.startProcess({ resume: c.sessionId });
    const plain = await new Promise((res) => c.proc.on('message', (m) => { if (m.type === 'system' && m.subtype === 'init') res(m); }));
    assert.strictEqual(plain.fake_settings_output_style, null);
    await until(() => c.initInfo && c.proc);
    const oldProc = c.proc;
    const session = c.sessionId;
    nextPick = (items) => items.find((i) => i.name === 'Concise');
    await c.outputStyleCommand('');
    assert.deepStrictEqual(pickItems.map((i) => i.name), ['default', 'Concise', 'Learning']);
    assert.strictEqual(pickItems[0].description, 'נוכחי');
    assert.strictEqual(pickItems[2].detail, 'Learn by doing, with TODO(human) hints');
    assert.strictEqual(c.outputStyle, 'Concise');
    assert.notStrictEqual(c.proc, oldProc);
    // The fake reports the session it was resumed with and the style it got in --settings.
    const init = await new Promise((res) => c.proc.on('message', (m) => { if (m.type === 'system' && m.subtype === 'init') res(m); }));
    assert.strictEqual(init.session_id, session);
    assert.strictEqual(init.fake_settings_output_style, 'Concise');
    assert.ok(posted.some((m) => m.type === 'notice' && m.text === 'סגנון התשובות הוחלף ל-Concise. השיחה ממשיכה.'));
    await until(() => posted.some((m) => m.type === 'outputStyle' && m.current === 'Concise'));
  } finally {
    nextPick = null;
    c.dispose();
  }
});

test('picking the current style does nothing; a listed name switches directly; the list missing shows a notice', async () => {
  const { c, posted } = setup();
  try {
    await until(() => c.sessionId && c.initInfo);
    const proc = c.proc;
    nextPick = (items) => items[0];
    await c.outputStyleCommand('');
    assert.strictEqual(c.proc, proc);
    assert.strictEqual(c.outputStyle, null);
    nextPick = () => { throw new Error('picker must not open'); };
    await c.outputStyleCommand('concise');
    assert.strictEqual(c.outputStyle, 'Concise');
    const saved = c.initInfo;
    c.initInfo = null;
    posted.length = 0;
    await c.outputStyleCommand('');
    assert.ok(posted.some((m) => m.type === 'notice'));
    c.initInfo = saved;
  } finally {
    nextPick = null;
    c.dispose();
  }
});

test('while busy a style switch is refused and nothing restarts, also when the turn starts during the picker', async () => {
  const { c, posted } = setup();
  try {
    await until(() => c.sessionId && c.initInfo);
    const proc = c.proc;
    c.busy = true;
    nextPick = (items) => items[1];
    await c.outputStyleCommand('');
    assert.strictEqual(c.proc, proc);
    assert.strictEqual(c.outputStyle, null);
    assert.ok(posted.some((m) => m.type === 'notice' && m.text.includes('סגנון תשובות')));
    c.busy = false;
    nextPick = (items) => { c.busy = true; return items[1]; };
    await c.outputStyleCommand('');
    assert.strictEqual(c.proc, proc);
    assert.strictEqual(c.outputStyle, null);
  } finally {
    c.busy = false;
    nextPick = null;
    c.dispose();
  }
});

test('after a switch, a CLI that reports a different style ends with that style as current', async () => {
  const { c, posted } = setup();
  try {
    await until(() => c.sessionId && c.initInfo);
    process.env.FAKE_CLAUDE_OUTPUT_STYLE = 'Learning'; // the restarted CLI falls back
    nextPick = (items) => items.find((i) => i.name === 'Concise');
    await c.outputStyleCommand('');
    assert.strictEqual(c.outputStyle, 'Concise', 'during the restart gap the chosen style holds');
    await until(() => c.outputStyle === 'Learning');
    assert.ok(posted.some((m) => m.type === 'outputStyle' && m.current === 'Learning'));
    nextPick = () => undefined; // cancel the picker
    await c.outputStyleCommand('');
    assert.strictEqual(pickItems.find((i) => i.description === 'נוכחי').name, 'Learning');
  } finally {
    delete process.env.FAKE_CLAUDE_OUTPUT_STYLE;
    nextPick = null;
    c.dispose();
  }
});
