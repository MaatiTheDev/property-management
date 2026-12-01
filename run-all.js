// Starts backend and frontend together for local development. Ctrl+C stops both.
const { spawn } = require('node:child_process');

const procs = [
  ['backend', ['run', 'start', '--prefix', 'backend']],
  ['frontend', ['run', 'start', '--prefix', 'frontend']],
].map(([name, args]) => {
  const p = spawn(process.platform === 'win32' ? 'npm.cmd' : 'npm', args, { stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32' });
  const tag = (d) => d.toString().split('\n').filter(Boolean).map((l) => `[${name}] ${l}`).join('\n') + '\n';
  p.stdout.on('data', (d) => process.stdout.write(tag(d)));
  p.stderr.on('data', (d) => process.stderr.write(tag(d)));
  p.on('exit', (code) => { console.log(`[${name}] exited (${code})`); shutdown(); });
  return p;
});

let stopping = false;
function shutdown() {
  if (stopping) return;
  stopping = true;
  procs.forEach((p) => p.kill());
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
