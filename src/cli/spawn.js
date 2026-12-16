// Starts the CLI executable. On Windows a bare name is resolved on PATH x PATHEXT,
// and .cmd/.bat files go through cmd.exe because Node cannot spawn them directly.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ENTRYPOINT = 'claude-local-vscode';

function resolveExecutable(command, env = process.env, platform = process.platform) {
  if (path.isAbsolute(command) || command.includes('/') || command.includes('\\')) return command;
  const dirs = (env.PATH || env.Path || '').split(path.delimiter).filter(Boolean);
  const exts = platform === 'win32'
    ? (env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)
    : [''];
  for (const dir of dirs) {
    for (const ext of platform === 'win32' && path.extname(command) ? [''] : exts) {
      const candidate = path.join(dir, command + ext.toLowerCase());
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return command;
}

function quoteForCmd(arg) {
  return arg === '' || /[\s"&|<>^()]/.test(arg) ? `"${arg.replace(/"/g, '""')}"` : arg;
}

// Pure: the exact call as it is run, for the log: the resolved executable, every argument (quoted
// when it has spaces or quotes), the working directory, and whether cmd.exe wraps it. The value
// after `-e` (`mcp add -e KEY=VALUE`), any Bearer token, and JSON string values whose key names a
// secret (`--settings` may carry env such as ANTHROPIC_AUTH_TOKEN) are masked; the environment is never shown.
function describeCall(exe, args, cwd, viaCmd = false) {
  const shown = args.map((raw, i) => {
    let a = String(raw);
    if (i > 0 && args[i - 1] === '-e') {
      const eq = a.indexOf('=');
      a = eq > 0 ? `${a.slice(0, eq)}=***` : '***';
    }
    a = a.replace(/(Bearer\s+)[^\s"']+/gi, '$1***')
      .replace(/("[\w-]{0,64}(?:TOKEN|KEY|SECRET|PASSWORD|AUTH)[\w-]{0,64}"\s*:\s*)"(?:[^"\\]|\\.)*"/gi, '$1"***"');
    return /[\s"]/.test(a) || a === '' ? `"${a.replace(/"/g, '\\"')}"` : a;
  });
  return `${[exe, ...shown].join(' ')} (cwd ${cwd || process.cwd()}${viaCmd ? ', via cmd.exe' : ''})`;
}

// log(text) is optional; it receives the exact call (describeCall) just before the process starts.
function spawnCli(claudePath, args, { cwd, env = process.env, log } = {}) {
  const exe = resolveExecutable(claudePath, env);
  const childEnv = { ...env, CLAUDE_CODE_ENTRYPOINT: ENTRYPOINT };
  const options = { cwd, env: childEnv, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true };
  const viaCmd = process.platform === 'win32' && /\.(cmd|bat)$/i.test(exe);
  if (log) log(`call ${describeCall(exe, args, cwd, viaCmd)}`);
  if (viaCmd) {
    const line = [exe, ...args].map(quoteForCmd).join(' ');
    return spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${line}"`], {
      ...options,
      windowsVerbatimArguments: true,
    });
  }
  return spawn(exe, args, options);
}

module.exports = { spawnCli, resolveExecutable, describeCall, ENTRYPOINT };
