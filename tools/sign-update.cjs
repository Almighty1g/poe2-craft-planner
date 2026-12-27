'use strict';
// Signs a finished installer: node tools/sign-update.cjs <installer.exe> <version> <private key.pem>
// Writes <installer.exe>.sig, which goes into the same GitHub release. The private key never belongs in this repository.
const crypto = require('node:crypto'), fs = require('node:fs'), path = require('node:path');
const {digest, genuine, signedText, installerName} = require('../updater.js');
(async () => {
  const [file, version, key] = process.argv.slice(2);
  if (!file || !version || !key) throw Error('Usage: sign-update.cjs <installer.exe> <version> <private key.pem>');
  if (path.basename(file) !== installerName(version)) throw Error('The installer has to be called ' + installerName(version));
  const sha512 = await digest(file), signature = crypto.sign(null, signedText(version, sha512), crypto.createPrivateKey(fs.readFileSync(key))).toString('base64');
  if (!genuine(version, sha512, signature)) throw Error('This key does not belong to the public key in updater.js');
  fs.writeFileSync(file + '.sig', signature + '\n');
  console.log('signed', path.basename(file), version);
})().catch(e => { console.error(e.message); process.exit(1); });
