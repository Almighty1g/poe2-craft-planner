'use strict';
// Measures searches: node run.cjs <root> <out.jsonl> <flow> <ms> <MB> [regexp on the names] [at once]. Every craft in a fresh process with so many MB for its heap.
// What is in the file already is not measured again.
const {spawn} = require('node:child_process'), fs = require('node:fs'), path = require('node:path'), {crafts} = require('./crafts.cjs'), [root, out, how, ms, mb, only = '.', many = '1'] = process.argv.slice(2);
const had = new Set(fs.existsSync(out) ? fs.readFileSync(out, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)).map(r => [r.name, r.how, r.limit, r.mb].join()) : []), list = crafts.filter(c => new RegExp(only).test(c.name) && !had.has([c.name, how, Number(ms), Number(mb)].join()));
const next = () => { const c = list.shift(); if (!c) return; const p = spawn(process.execPath, [`--max-old-space-size=${mb}`, path.join(__dirname, 'one.cjs'), path.resolve(root), c.name, how, ms]), said = {stdout: '', stderr: ''}, began = Date.now(); for (const s of ['stdout', 'stderr']) p[s].on('data', d => { said[s] += d; });
  p.on('close', code => { let row; try { row = JSON.parse(said.stdout.trim().split('\n').pop()); } catch (e) { row = {name: c.name, how, limit: Number(ms), ok: false, why: /heap|memory/i.test(said.stderr) ? 'out of memory' : `ended with ${code}: ${said.stderr.trim().split('\n').slice(-1)[0] || ''}`.slice(0, 200), ms: Date.now() - began}; } fs.appendFileSync(out, JSON.stringify({...row, mb: Number(mb)}) + '\n'); next(); }); };
for (let k = 0; k < Number(many); k++) next();
