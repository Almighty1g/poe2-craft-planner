'use strict';
// Runs a Python program for a test. Its input comes from a file, not through a pipe: now and then (Node 22 on macOS) a long input given to spawnSync was never closed, and the child waited for the rest of it for
// ever. One that does not come to its end within a minute is ended, and the test says so.
const {spawnSync} = require('node:child_process'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const LIMIT = 60000, noPython = () => spawnSync('python3', ['--version'], {timeout: LIMIT}).status !== 0 && 'no Python here';
function python(args, {input = null, ...options} = {}) {
  const dir = input == null ? null : fs.mkdtempSync(path.join(os.tmpdir(), 'poe2-python-')), file = dir && path.join(dir, 'input.txt'); let fd = null;
  try {
    if (dir) { fs.writeFileSync(file, input); fd = fs.openSync(file, 'r'); }
    const r = spawnSync('python3', args, {encoding: 'utf8', maxBuffer: 1 << 26, timeout: LIMIT, ...options, stdio: [fd == null ? 'ignore' : fd, 'pipe', 'pipe']}); if (r.error) throw Error(`python3 ${args.slice(-1)} did not come to its end: ${r.error.message}`); return r;
  } finally { if (fd != null) fs.closeSync(fd); if (dir) { fs.unlinkSync(file); fs.rmdirSync(dir); } }
}
module.exports = {python, noPython};
