import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const moduleURL = new URL('./closed-output.ts', import.meta.url).href;

async function runWithClosedOutput(setup: string): Promise<{ code: unknown; uncaught: boolean }> {
  const script = `
    import { ignoreClosedOutput } from ${JSON.stringify(moduleURL)};
    let uncaught = false;
    process.on('uncaughtException', () => { uncaught = true; });
    ${setup}
    process.once('message', () => {
      let lines = 0;
      const timer = setInterval(() => {
        process.stdout.write('line\\n');
        process.stderr.write('line\\n');
        lines += 1;
        if (lines < 5) return;
        clearInterval(timer);
        process.send({ uncaught }, () => process.exit(0));
      }, 20);
    });
    process.send('ready');
  `;
  const child = spawn(process.execPath, ['--no-warnings', '--input-type=module', '-e', script], {
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  const { stdout, stderr } = child;
  assert.ok(stdout && stderr);
  try {
    await once(child, 'message');
    const closed = Promise.all([once(stdout, 'close'), once(stderr, 'close')]);
    stdout.destroy();
    stderr.destroy();
    await closed;
    const report = once(child, 'message');
    const exit = once(child, 'exit');
    child.send('write');
    const [message] = await report;
    const [code] = await exit;
    return { code, uncaught: message.uncaught === true };
  } finally {
    child.kill();
  }
}

test('Studio keeps running without an uncaught error after the console that launched it closes', async () => {
  assert.deepEqual(await runWithClosedOutput(''), { code: 0, uncaught: true });
  assert.deepEqual(
    await runWithClosedOutput('ignoreClosedOutput([process.stdout, process.stderr]);'),
    { code: 0, uncaught: false },
  );
});
