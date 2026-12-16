const test = require('node:test');
const assert = require('node:assert');
const { redact, formatLine, shouldLog, createBuffer, MAX_LINE } = require('../src/util/log-buffer');
const { describeCall } = require('../src/cli/spawn');

test('redact masks keys, bearer tokens and env-style secrets', () => {
  assert.strictEqual(redact('key sk-abcdefgh12345 end'), 'key *** end');
  assert.strictEqual(redact('Authorization: Bearer abc.def-ghi12345'), 'Authorization: ***');
  assert.strictEqual(redact('ANTHROPIC_AUTH_TOKEN=xyz123 ok'), '*** ok');
  assert.strictEqual(redact('API_KEY: hunter2'), '***');
});

test('redact masks a JSON string value under a secret-named key and keeps the rest', () => {
  const json = JSON.stringify({ ANTHROPIC_AUTH_TOKEN: 'abc123secret', ANTHROPIC_BASE_URL: 'http://gw' });
  assert.strictEqual(redact(json), '{"ANTHROPIC_AUTH_TOKEN":"***","ANTHROPIC_BASE_URL":"http://gw"}');
  const line = formatLine(new Date(), 'info', 'spawn', `--settings env ${json}`);
  assert.ok(!line.includes('abc123secret'));
  assert.ok(line.includes('"ANTHROPIC_BASE_URL":"http://gw"'));
});

test('redact masks secret JSON values in the escaped form (JSON quoted inside a string)', () => {
  const inner = JSON.stringify({ API_KEY: 'v', MODEL: 'm' });
  const quoted = JSON.stringify(`--settings ${inner}`);
  assert.strictEqual(redact(String.raw`\"API_KEY\":\"v\",\"MODEL\":\"m\"`), String.raw`\"API_KEY\":\"***\",\"MODEL\":\"m\"`);
  const out = redact(quoted);
  assert.ok(!out.includes('"v"') && !out.includes('\\"v\\"'));
  assert.ok(out.includes('MODEL'));
});

test('redact secret-key match is case-insensitive and tolerates spaces around the colon', () => {
  assert.strictEqual(redact('{"apiKey":"k1","Authorization":"Basic zzz"}'), '{"apiKey":"***","Authorization":"***"}');
  assert.strictEqual(redact('{"db_password" : "p w"}'), '{"db_password" : "***"}');
  assert.strictEqual(redact(String.raw`\"clientSecret\" : \"s\"`), String.raw`\"clientSecret\" : \"***\"`);
});

test('redact masks an empty secret value and values with escaped quotes', () => {
  assert.strictEqual(redact('{"API_KEY":""}'), '{"API_KEY":"***"}');
  assert.strictEqual(redact('{"PASSWORD":"pa\\"ss\\\\x","NAME":"n"}'), '{"PASSWORD":"***","NAME":"n"}');
  assert.strictEqual(redact(String.raw`\"PASSWORD\":\"pa\\\"ss\",\"NAME\":\"n\"`), String.raw`\"PASSWORD\":\"***\",\"NAME\":\"n\"`);
});

test('redact leaves non-secret JSON keys and values readable', () => {
  const json = '{"model":"sonnet","outputStyle":"Explanatory","cwd":"C:\\\\work"}';
  assert.strictEqual(redact(json), json);
  assert.strictEqual(redact('{"secretValue":"x","note":"my key is fine"}'), '{"secretValue":"***","note":"my key is fine"}');
});

test('redact secret-JSON patterns stay linear on long hostile input', () => {
  const start = Date.now();
  redact(`"${'A'.repeat(200000)}`);
  redact(`\\"${'A'.repeat(200000)}`);
  redact(`{"KEY":"${'\\'.repeat(100000)}`);
  assert.ok(Date.now() - start < 2000);
});

test('formatLine keeps a describeCall line readable and still masks its secret', () => {
  const settings = JSON.stringify({ env: { ANTHROPIC_AUTH_TOKEN: 'abc123secret', ANTHROPIC_BASE_URL: 'http://gw' } });
  const call = describeCall('claude', ['--settings', settings, '-p'], 'C:\\w');
  const line = formatLine(new Date(), 'info', 'spawn', `call ${call}`);
  assert.ok(!line.includes('abc123secret'));
  assert.ok(line.includes('ANTHROPIC_AUTH_TOKEN'));
  assert.ok(line.includes('ANTHROPIC_BASE_URL'));
  assert.ok(line.includes('http://gw'));
  assert.ok(line.includes('(cwd C:\\w)'));
  assert.strictEqual((line.match(/\*\*\*/g) || []).length, 1);
});

test('formatLine of describeCall leaks no tail of a secret that holds a quote or backslash', () => {
  const settings = JSON.stringify({ env: { ANTHROPIC_AUTH_TOKEN: 'ab"cd\\ef', ANTHROPIC_BASE_URL: 'http://x' } });
  const line = formatLine(new Date(), 'info', 'spawn', `call ${describeCall('claude', ['--settings', settings], 'd')}`);
  assert.ok(!line.includes('cd'), line);
  assert.ok(!line.includes('ef'), line);
  assert.ok(line.includes('ANTHROPIC_BASE_URL'), line);
  assert.ok(line.includes('http://x'), line);
});

test('formatLine of describeCall masks a hyphenated secret key with a quote in its value', () => {
  const settings = JSON.stringify({ 'x-api-key': 'head"tailzz', model: 'sonnet' });
  const line = formatLine(new Date(), 'info', 'spawn', `call ${describeCall('claude', ['--settings', settings], 'd')}`);
  assert.ok(!line.includes('head'), line);
  assert.ok(!line.includes('tailzz'), line);
  assert.ok(line.includes('x-api-key'), line);
  assert.ok(line.includes('sonnet'), line);
});

test('describeCall masks the value after -e and a Bearer token', () => {
  const call = describeCall('claude', ['mcp', 'add', '-e', 'MY_VAR=hush', '--header', 'Authorization: Bearer abcdef123456'], 'd');
  assert.ok(!call.includes('hush') && !call.includes('abcdef123456'), call);
  assert.ok(call.includes('MY_VAR=***'), call);
});

test('redact masks a harmless key that only contains a secret word (over-masking is pinned)', () => {
  assert.strictEqual(redact('{"MAX_CONTEXT_TOKENS":"200000"}'), '{"MAX_CONTEXT_TOKENS":"***"}');
});

test('redact masks a value holding a comma and keeps the next key', () => {
  assert.strictEqual(redact('{"API_KEY":"a,b","MODEL":"m"}'), '{"API_KEY":"***","MODEL":"m"}');
});

test('redact keeps one line and cuts long text', () => {
  assert.strictEqual(redact('a\nb\r\nc'), 'a b c');
  const out = redact('x'.repeat(MAX_LINE + 10));
  assert.ok(out.endsWith(`(${MAX_LINE + 10} chars)`));
});

test('formatLine has timestamp, level mark and tag', () => {
  const d = new Date(2026, 0, 1, 9, 8, 7, 6);
  assert.strictEqual(formatLine(d, 'info', 'spawn', 'x'), '09:08:07.006 [spawn] x');
  assert.strictEqual(formatLine(d, 'warn', 'mcp', 'x'), '09:08:07.006 WARN [mcp] x');
});

test('shouldLog hides debug unless the level is debug', () => {
  assert.strictEqual(shouldLog('debug', 'info'), false);
  assert.strictEqual(shouldLog('debug', undefined), false);
  assert.strictEqual(shouldLog('debug', 'debug'), true);
  assert.strictEqual(shouldLog('info', 'info'), true);
  assert.strictEqual(shouldLog('error', 'info'), true);
});

test('buffer keeps only the newest lines', () => {
  const b = createBuffer(3);
  for (const l of ['1', '2', '3', '4']) b.push(l);
  assert.strictEqual(b.text(), '2\n3\n4');
  assert.strictEqual(b.size(), 3);
});
