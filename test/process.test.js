// Runs the real CliProcess against dev/fake-claude.js over a pipe.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { CliProcess } = require('../src/cli/process');
const { buildArgs } = require('../src/cli/args');
const { createStreamTranslator } = require('../src/panels/event-translator');

const FAKE = path.join(__dirname, '..', 'dev', 'fake-claude.js');
const FAKE_CMD = path.join(__dirname, '..', 'dev', 'fake-claude.cmd');

function start(extraArgs = {}, claudePath = process.execPath, prefix = [FAKE]) {
  return new CliProcess({ claudePath, args: [...prefix, ...buildArgs(extraArgs)], cwd: process.cwd() });
}

function collect(proc) {
  const translate = createStreamTranslator();
  const events = [];
  proc.on('message', (m) => events.push(...translate(m)));
  return events;
}

function waitFor(proc, events, pred, ms = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    const check = () => {
      if (pred(events)) {
        clearTimeout(timer);
        proc.off('message', onMsg);
        resolve();
      }
    };
    const onMsg = () => setImmediate(check);
    proc.on('message', onMsg);
    check();
  });
}

test('initialize returns commands and models', async () => {
  const proc = start();
  const info = await proc.request('initialize');
  assert.ok(info.commands.some((c) => c.name === 'compact'));
  assert.ok(info.models.some((m) => m.value === 'default'));
  proc.kill();
});

test('a reply streams and ends with one final text block and a result', async () => {
  const proc = start();
  const events = collect(proc);
  await proc.request('initialize');
  proc.sendUserText('hello');
  await waitFor(proc, events, (e) => e.some((x) => x.kind === 'result'));
  const deltas = events.filter((e) => e.kind === 'delta');
  const finals = events.filter((e) => e.kind === 'block');
  assert.ok(deltas.length > 1);
  assert.strictEqual(finals.length, 1);
  assert.strictEqual(finals[0].key, deltas[0].key, 'final block reuses the streamed key');
  assert.strictEqual(deltas.map((d) => d.text).join(''), finals[0].text);
  assert.ok(events.some((e) => e.kind === 'session'));
  proc.kill();
});

test('can_use_tool reaches us and our answer reaches the CLI', async () => {
  const proc = start();
  const events = collect(proc);
  proc.on('controlRequest', (id, req) => {
    assert.strictEqual(req.subtype, 'can_use_tool');
    assert.strictEqual(req.tool_name, 'Bash');
    proc.respond(id, { behavior: 'deny', message: 'no thanks' });
  });
  proc.sendUserText('run a tool');
  await waitFor(proc, events, (e) => e.some((x) => x.kind === 'result'));
  const result = events.find((e) => e.kind === 'toolResult');
  assert.strictEqual(result.isError, true);
  assert.strictEqual(result.text, 'no thanks');
  proc.kill();
});

test('interrupt stops a slow reply', async () => {
  const proc = start();
  const events = collect(proc);
  proc.sendUserText('slow please');
  await waitFor(proc, events, (e) => e.filter((x) => x.kind === 'delta').length > 2);
  await proc.interrupt();
  await waitFor(proc, events, (e) => e.some((x) => x.kind === 'result'));
  assert.strictEqual(events.find((e) => e.kind === 'result').isError, true);
  proc.kill();
});

test('a .cmd path with spaces runs through cmd.exe', { skip: process.platform !== 'win32' }, async () => {
  const proc = start({}, FAKE_CMD, []);
  const info = await proc.request('initialize');
  assert.ok(info.commands.length > 0);
  proc.kill();
});

test('a missing executable reports a spawn error on exit', async () => {
  const proc = new CliProcess({ claudePath: 'definitely-not-claude-xyz', args: [], cwd: process.cwd() });
  const info = await new Promise((resolve) => proc.on('exit', resolve));
  assert.ok(info.error);
});

test('env passed to CliProcess reaches the child', async () => {
  const proc = new CliProcess({
    claudePath: process.execPath,
    args: ['-e', 'process.stdout.write(JSON.stringify({type:"x",v:process.env.CL_TEST_VAR+"|"+process.env.CLAUDE_CODE_ENTRYPOINT})+"\\n")'],
    cwd: process.cwd(),
    env: { ...process.env, CL_TEST_VAR: 'hello' },
  });
  const msgs = [];
  proc.on('message', (m) => msgs.push(m));
  await waitFor(proc, msgs, (m) => m.length > 0);
  assert.strictEqual(msgs[0].v, 'hello|claude-local-vscode');
});

const { describeCall } = require('../src/cli/spawn');

test('describeCall shows the exact call, quoting arguments with spaces or quotes', () => {
  const line = describeCall('C:/Claude Code/claude-bin.exe', ['-p', '--settings', '{"model":"q"}', 'a b', ''], 'C:/work dir');
  assert.strictEqual(line, 'C:/Claude Code/claude-bin.exe -p --settings "{\\"model\\":\\"q\\"}" "a b" "" (cwd C:/work dir)');
  assert.match(describeCall('x.cmd', [], 'd', true), /\(cwd d, via cmd\.exe\)$/);
});

test('describeCall masks the value after -e and Bearer tokens', () => {
  const line = describeCall('claude', ['mcp', 'add', '-e', 'API_KEY=abc123', '-e', 'novalue',
    '--mcp-config', '{"headers":{"Authorization":"Bearer s3cr3t-token-value"}}'], 'd');
  assert.ok(!line.includes('abc123'));
  assert.ok(!line.includes('s3cr3t'));
  assert.ok(line.includes('API_KEY=***'));
  assert.ok(line.includes(' -e *** '));
  assert.ok(line.includes('Authorization\\":\\"***'));
  assert.ok(describeCall('c', ['--header', 'Bearer abcdefgh123'], 'd').includes('"Bearer ***"'));
});

test('describeCall masks secret values inside the --settings JSON', () => {
  const settings = JSON.stringify({ model: 'qwen', env: { ANTHROPIC_AUTH_TOKEN: 'tok-secret-1', ANTHROPIC_BASE_URL: 'http://gw' } });
  const line = describeCall('claude', ['--settings', settings], 'd');
  assert.ok(!line.includes('tok-secret-1'));
  assert.ok(line.includes('ANTHROPIC_AUTH_TOKEN\\":\\"***'));
  assert.ok(line.includes('http://gw') && line.includes('qwen'));
});

test('CliProcess logs the exact call under the spawn tag before the child starts', async () => {
  const lines = [];
  const proc = new CliProcess({
    claudePath: process.execPath, args: [FAKE, ...buildArgs({})], cwd: process.cwd(),
    log: (text, tag) => lines.push({ text, tag }), navTools: null,
  });
  await proc.request('initialize');
  const call = lines.find((l) => l.tag === 'spawn' && l.text.startsWith('call '));
  assert.ok(call, 'a spawn call line is logged');
  assert.ok(call.text.includes(process.execPath) && call.text.includes('fake-claude.js'));
  assert.ok(call.text.includes(`(cwd ${process.cwd()}`));
  proc.kill();
});
