'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), crypto = require('node:crypto'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const {EventEmitter} = require('node:events');
const U = require('../updater.js');
const {privateKey, publicKey} = crypto.generateKeyPairSync('ed25519'), key = publicKey.export({type: 'spki', format: 'pem'});
const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'planner-update-')), 'setup.exe'); fs.writeFileSync(file, 'the new installer');
const sign = async (version, f = file, k = privateKey) => crypto.sign(null, U.signedText(version, await U.digest(f)), k).toString('base64');
function setup({current = '1.8.0-beta.2', signature, ok = true, offer = '1.8.0-beta.3', check} = {}) {
  const auto = new EventEmitter(), told = [], asked = []; auto.installed = 0; auto.quitAndInstall = () => { auto.installed++; };
  auto.checkForUpdates = check || (async () => { if (offer) auto.emit('update-available', {version: offer}); });
  const updater = U.createUpdater({autoUpdater: auto, current, key, tell: s => told.push(s.state), fetch: async url => { asked.push(url); return {ok, text: async () => signature}; }});
  const done = async () => { auto.emit('update-downloaded', {version: offer, downloadedFile: file}); for (let i = 0; i < 50 && updater.status().state === 'downloading'; i++) await new Promise(r => setTimeout(r, 5)); };
  return {auto, told, asked, updater, done};
}

test('a signed installer is downloaded, checked and only installed when asked', async () => {
  const s = setup({signature: await sign('1.8.0-beta.3')});
  assert.equal(s.auto.autoInstallOnAppQuit, false); assert.equal(s.auto.allowDowngrade, false);
  await s.updater.check(); assert.equal(s.updater.status().state, 'downloading'); assert.equal(s.updater.install(), false);
  await s.done(); assert.deepEqual(s.told, ['downloading', 'ready']); assert.equal(s.auto.installed, 0);
  assert.deepEqual(s.asked, ['https://github.com/Almighty1g/poe2-craft-planner/releases/download/v1.8.0-beta.3/PoE2-Craft-Planner-Setup-1.8.0-beta.3.exe.sig']);
  assert.equal(s.updater.install(), true); assert.equal(s.auto.installed, 1);
});

test('an installer without the right signature is never installed', async () => {
  const other = crypto.generateKeyPairSync('ed25519').privateKey, wrong = file + '2'; fs.writeFileSync(wrong, 'something else');
  for (const [name, opts] of Object.entries({
    'another key': {signature: await sign('1.8.0-beta.3', file, other)}, 'another file': {signature: await sign('1.8.0-beta.3', wrong)},
    'an older version\'s signature': {signature: await sign('1.8.0-beta.2')}, 'garbage': {signature: '<html>not found</html>'}, 'nothing': {signature: ''}, 'no signature file': {signature: await sign('1.8.0-beta.3'), ok: false}})) {
    const s = setup(opts); await s.updater.check(); await s.done();
    assert.equal(s.updater.status().state, 'failed', name); assert.equal(s.updater.install(), false, name); assert.equal(s.auto.installed, 0, name);
  }
});

test('betas are for betas; no update and no network leave the app alone', async () => {
  assert.equal(setup().auto.allowPrerelease, true); assert.equal(setup({current: '1.8.0'}).auto.allowPrerelease, false);
  const none = setup({offer: null}); await none.updater.check(); assert.equal(none.updater.status().state, 'none'); assert.deepEqual(none.told, []);
  const offline = setup({check: async () => { throw Error('offline'); }}); await offline.updater.check(); assert.equal(offline.updater.status().state, 'failed');
  const ready = setup({signature: await sign('1.8.0-beta.3')}); await ready.updater.check(); await ready.done(); ready.auto.emit('error', Error('late')); assert.equal(ready.updater.status().state, 'ready');
});

test('the packaged app carries the updater, and its version is told once', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../package.json'), 'utf8')), main = fs.readFileSync(path.join(__dirname, '../main.js'), 'utf8');
  assert.ok(pkg.build.files.includes('updater.js')); assert.ok(pkg.dependencies['electron-updater']); assert.equal(pkg.build.nsis.artifactName.replace('${version}', pkg.version), U.installerName(pkg.version));
  assert.match(main, /const APP_VERSION = require\("\.\/package\.json"\)\.version;/);
  assert.doesNotMatch(U.UPDATE_PUBKEY, /PRIVATE/);
});
