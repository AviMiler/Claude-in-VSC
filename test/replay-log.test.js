const test = require('node:test');
const assert = require('node:assert');
const r = require('../src/panels/replay-log');

const events = (...evs) => ({ type: 'events', events: evs });

test('streamed pieces fold into one block, and the final block replaces them in place', () => {
  const log = r.createReplayLog();
  r.addUser(log, 'שלום');
  r.record(log, events({ kind: 'delta', key: 'm:0', blockType: 'text', text: 'He' }));
  r.record(log, events({ kind: 'tool', key: 'm:1', id: 't1', name: 'Read', input: {}, final: false }));
  r.record(log, events({ kind: 'delta', key: 'm:0', blockType: 'text', text: 'llo' }));
  assert.strictEqual(log.items[1].ev.text, 'Hello');
  r.record(log, events({ kind: 'block', key: 'm:0', blockType: 'text', text: 'Hello!' }));
  r.record(log, events({ kind: 'delta', key: 'm:0', blockType: 'text', text: ' late' }));
  r.record(log, events({ kind: 'tool', key: 'm:1', id: 't1', name: 'Read', input: { file_path: 'a' }, final: true }));
  r.record(log, events({ kind: 'tool', key: 'm:1', id: 't1', name: 'Read', input: {}, final: false }));
  r.record(log, events({ kind: 'status', status: 'compacting' }, { kind: 'result', isError: false }));
  const { items } = r.replay(log);
  assert.deepStrictEqual(items.map((i) => i.ev.kind), ['user', 'block', 'tool', 'result']);
  assert.strictEqual(items[1].ev.text, 'Hello!');
  assert.deepStrictEqual(items[2].ev.input, { file_path: 'a' });
});

test('snapshots keep the last message of each type; agent cards merge by id', () => {
  const log = r.createReplayLog();
  r.record(log, { type: 'mode', value: 'plan' });
  r.record(log, { type: 'mode', value: 'default' });
  r.record(log, { type: 'agentCards', cards: [{ id: 'a', state: 'running' }] });
  r.record(log, { type: 'agentCards', cards: [{ id: 'b', state: 'running' }, { id: 'a', state: 'done' }] });
  r.record(log, { type: 'notice', text: 'not kept' });
  const { snapshots } = r.replay(log);
  assert.deepStrictEqual(snapshots.find((s) => s.type === 'mode').value, 'default');
  assert.deepStrictEqual(snapshots.find((s) => s.type === 'agentCards').cards, [{ id: 'a', state: 'done' }, { id: 'b', state: 'running' }]);
  assert.strictEqual(snapshots.some((s) => s.type === 'notice'), false);
});

test('a loaded transcript is the new base; sent texts come from it and from the live items', () => {
  const log = r.createReplayLog();
  r.addUser(log, 'old');
  r.record(log, { type: 'planReady' });
  r.record(log, { type: 'sessionLoaded', id: 's', title: 't', events: [{ kind: 'user', text: 'a' }, { kind: 'block', key: 'k', text: 'x' }] });
  assert.strictEqual(r.replay(log).items.length, 0);
  r.addUser(log, 'b');
  assert.deepStrictEqual(r.sentTexts(log), ['a', 'b']);
  assert.strictEqual(r.replay(log).base.id, 's');
});

test('injected editor-context text is not kept for the restored view', () => {
  const log = r.createReplayLog();
  r.record(log, events({ kind: 'block', key: 'm:0', blockType: 'text', text: '<ide_opened_file>The user opened the file a.js in the IDE.</ide_opened_file>' }));
  r.record(log, events({ kind: 'delta', key: 'm:1', blockType: 'text', text: '<ide_selection>x</ide_selection>' }));
  assert.strictEqual(r.replay(log).items.length, 0);
});

test('the cap constants are sane', () => {
  assert.strictEqual(r.MAX_ITEMS, 2000);
  assert.strictEqual(r.MAX_CHARS, 2000000);
  assert.ok(r.TRIM_TARGET > 0 && r.TRIM_TARGET < 1);
});

test('under the cap nothing is dropped', () => {
  const log = r.createReplayLog();
  for (let i = 0; i < r.MAX_ITEMS; i++) r.addUser(log, 'm' + i);
  const { items } = r.replay(log);
  assert.strictEqual(items.length, r.MAX_ITEMS);
  assert.strictEqual(items[0].ev.text, 'm0');
});

test('over the item cap the oldest go and the newest stay', () => {
  const log = r.createReplayLog();
  const total = r.MAX_ITEMS + 5;
  for (let i = 0; i < total; i++) r.addUser(log, 'm' + i);
  const { items } = r.replay(log);
  assert.ok(items.length <= r.MAX_ITEMS);
  assert.strictEqual(items[items.length - 1].ev.text, 'm' + (total - 1));
  assert.notStrictEqual(items[0].ev.text, 'm0');
});

test('over the character cap the oldest go', () => {
  const log = r.createReplayLog();
  const big = 'x'.repeat(200000);
  for (let i = 0; i < 20; i++) r.addUser(log, big + i);
  const { items } = r.replay(log);
  assert.ok(items.length < 20);
  assert.ok(log.chars <= r.MAX_CHARS);
  assert.ok(items[items.length - 1].ev.text.endsWith('19'));
});

test('after a trim a streaming block and a tool result still hit their own items', () => {
  const log = r.createReplayLog();
  r.record(log, events({ kind: 'delta', key: 's:0', blockType: 'text', text: 'He' }));
  r.record(log, events({ kind: 'tool', key: 's:1', id: 'tool-live', name: 'Bash', input: {}, final: false }));
  r.record(log, events({ kind: 'block', key: 'old:0', blockType: 'text', text: 'old' }));
  for (let i = 0; i < r.MAX_ITEMS + 10; i++) r.addUser(log, 'm' + i);
  r.record(log, events({ kind: 'delta', key: 's:0', blockType: 'text', text: 'llo' }));
  r.record(log, events({ kind: 'tool', key: 's:1', id: 'tool-live', name: 'Bash', input: {}, final: true, result: 'ok' }));
  const { items } = r.replay(log);
  assert.ok(items.length <= r.MAX_ITEMS);
  assert.strictEqual(items.filter((i) => i.ev.kind === 'delta').length, 1);
  assert.strictEqual(items.find((i) => i.ev.kind === 'delta').ev.text, 'Hello');
  const tool = items.filter((i) => i.ev.kind === 'tool');
  assert.strictEqual(tool.length, 1);
  assert.strictEqual(tool[0].ev.result, 'ok');
  assert.strictEqual(items.some((i) => i.ev.key === 'old:0'), false);
  assert.strictEqual(items.filter((i) => i.ev.kind === 'user').length, items.length - 2);
});

test('a block that was dropped does not corrupt others; maps point at the right items', () => {
  const log = r.createReplayLog();
  for (let i = 0; i < r.MAX_ITEMS + 50; i++) {
    r.record(log, events({ kind: 'block', key: 'k' + i, blockType: 'text', text: 't' + i }));
  }
  for (const [key, at] of log.blocks) assert.strictEqual(log.items[at].ev.key, key);
  assert.strictEqual(log.blocks.size, log.items.length);
});

// "Show all CLI activity": the new event kinds must come back after a switch, and stay capped.

const act = (title, extra) => ({ kind: 'activity', variant: 'hook', title, ...extra });

test('activity rows and result details are replayed in order', () => {
  const log = r.createReplayLog();
  r.record(log, events(
    { kind: 'session', sessionId: 's' }, act('התחלת סשן', { variant: 'session' }),
    { kind: 'tool', key: 'm:0', id: 't1', name: 'Bash', input: {}, final: true },
    act('הוק הסתיים', { text: 'stdout:\nout', level: 'error' }),
    { kind: 'result', isError: false, subtype: 'success', numTurns: 3, permissionDenials: ['Bash'] },
  ));
  const { items } = r.replay(log);
  assert.deepStrictEqual(items.map((i) => i.ev.kind), ['session', 'activity', 'tool', 'activity', 'result']);
  assert.deepStrictEqual(items[3].ev, act('הוק הסתיים', { text: 'stdout:\nout', level: 'error' }));
  assert.strictEqual(items[4].ev.numTurns, 3);
  assert.deepStrictEqual(items[4].ev.permissionDenials, ['Bash']);
});

test('tool progress folds into its tool item (latest wins, survives the final input) and adds no item', () => {
  const log = r.createReplayLog();
  r.record(log, events({ kind: 'tool', key: 'm:0', id: 't1', name: 'Bash', input: {}, final: false }));
  r.record(log, events({ kind: 'toolProgress', toolUseId: 't1', elapsedSeconds: 2 }, { kind: 'toolProgress', toolUseId: 't1', elapsedSeconds: 5 }));
  r.record(log, events({ kind: 'toolProgress', toolUseId: 'unknown', elapsedSeconds: 9 }));
  assert.strictEqual(log.items.length, 1);
  assert.strictEqual(log.items[0].ev.elapsedSeconds, 5);
  r.record(log, events({ kind: 'tool', key: 'm:0', id: 't1', name: 'Bash', input: { command: 'ls' }, final: true }));
  const [tool] = r.replay(log).items;
  assert.deepStrictEqual(tool.ev.input, { command: 'ls' });
  assert.strictEqual(tool.ev.final, true);
  assert.strictEqual(tool.ev.elapsedSeconds, 5);
  // The tool item is never a stale copy: later progress after the final still lands.
  r.record(log, events({ kind: 'toolProgress', toolUseId: 't1', elapsedSeconds: 8 }));
  assert.strictEqual(r.replay(log).items[0].ev.elapsedSeconds, 8);
});

test('streamed tool input updates the running tool item in place, keeps its progress, and the final input wins', () => {
  const log = r.createReplayLog();
  r.record(log, events({ kind: 'tool', key: 'm:0', id: 't1', name: 'Write', input: {}, final: false }));
  r.record(log, events({ kind: 'toolProgress', toolUseId: 't1', elapsedSeconds: 2 }));
  r.record(log, events({ kind: 'toolInput', key: 'm:0', id: 't1', input: { file_path: 'a' } }));
  assert.strictEqual(log.items.length, 1);
  assert.deepStrictEqual(log.items[0].ev.input, { file_path: 'a' });
  r.record(log, events({ kind: 'toolInput', key: 'm:0', id: 't1', input: {}, partialJson: '{"fi' }));
  assert.strictEqual(log.items[0].ev.partialJson, '{"fi');
  assert.strictEqual(log.items[0].ev.name, 'Write');
  assert.strictEqual(log.items[0].ev.elapsedSeconds, 2);
  r.record(log, events({ kind: 'tool', key: 'm:0', id: 't1', name: 'Write', input: { file_path: 'a', content: 'x' }, final: true }));
  // A late piece after the final input, and one for an unknown tool, change nothing.
  r.record(log, events({ kind: 'toolInput', key: 'm:0', id: 't1', input: { file_path: 'zzz' } }));
  r.record(log, events({ kind: 'toolInput', key: 'm:9', id: 'nope', input: { a: 1 } }));
  const { items } = r.replay(log);
  assert.strictEqual(items.length, 1);
  assert.deepStrictEqual(items[0].ev.input, { file_path: 'a', content: 'x' });
  assert.strictEqual(items[0].ev.partialJson, undefined);
  assert.strictEqual(items[0].ev.final, true);
});

test('the cap drops the oldest activity rows but keeps the newest and a running tool with its progress', () => {
  const log = r.createReplayLog();
  r.record(log, events({ kind: 'tool', key: 'm:0', id: 'live', name: 'Bash', input: {}, final: false }));
  r.record(log, events({ kind: 'toolProgress', toolUseId: 'live', elapsedSeconds: 3 }));
  for (let i = 0; i < r.MAX_ITEMS + 500; i++) r.record(log, events(act(`row ${i}`)));
  const { items } = r.replay(log);
  assert.ok(items.length <= r.MAX_ITEMS);
  assert.strictEqual(items[items.length - 1].ev.title, `row ${r.MAX_ITEMS + 499}`);
  assert.strictEqual(items[0].ev.id, 'live');
  assert.strictEqual(items[0].ev.elapsedSeconds, 3);
  // The index map still points at the right item after the trim.
  r.record(log, events({ kind: 'toolProgress', toolUseId: 'live', elapsedSeconds: 4 }));
  assert.strictEqual(r.replay(log).items[0].ev.elapsedSeconds, 4);
});

test('big generic rows are capped by size too', () => {
  const log = r.createReplayLog();
  const json = 'x'.repeat(20000);
  for (let i = 0; i < 300; i++) r.record(log, events({ kind: 'activity', variant: 'generic', title: 'אירוע CLI', tag: `t${i}`, json }));
  assert.ok(log.chars <= r.MAX_CHARS);
  assert.ok(log.items.length < 300);
  assert.strictEqual(r.replay(log).items.pop().ev.tag, 't299');
});
