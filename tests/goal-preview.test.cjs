'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm');
const fs = require('node:fs'), path = require('node:path');
const {page, inPage, text} = require('./support/page-kit.cjs');
const E = page(), X = E.context;
vm.runInContext(fs.readFileSync(path.join(__dirname, '../renderer/base-items.js'), 'utf8'), X);
const baseItem = inPage(E, 'const baseItems=', 'const kindKnown=', 'baseItem');
const preview = inPage(E, 'const RARE_PRE=', '// Under it the item in hand', 'itemPreviewHTML', {baseItem, lastPlanned: null});
const mods = ['Fire', 'Cold', 'Lightning'].map(n => ({type: 'suffix', name: n + ' Resistance'}));

test('#70 distinguish a required suffix from one of several alternatives', () => {
  const render = (wanted, atLeast, must) => text(preview(E.BASES['1'], mods.slice(0, wanted), {wanted, atLeast, must}));
  const one = render(2, 1, ['Fire Resistance']);
  assert.match(one, /Fire Resistance required/);
  assert.match(one, /Cold Resistance optional/);
  assert.doesNotMatch(one, /Any 1/);
  assert.match(render(3, 2, ['Fire Resistance']), /plus at least 1 other mod/);
  assert.match(render(2, 1, []), /Any 1 of these/);
  assert.doesNotMatch(render(2, 2, []), /optional|Any 2/);
});

test('#68 render only the copied implicit or a collapsed list of alternatives, keeping shared restrictions', () => {
  const amulet = E.BASES['2'];
  for (const [name, count] of [['Lament Amulet', 42], ['Portent Amulet', 9], ['Absent Amulet', 7]]) {
    const line = baseItem(amulet, name)[2], html = X.baseImplicitHTML(line);
    assert.ok(html.includes('One of ' + count + ' possible skills'));
    assert.match(html, /Modifier allowed/);
    assert.doesNotMatch(html, /\{variant:|<details [^>]*open/);
  }
  const line = baseItem(amulet, 'Lament Amulet')[2];
  const skill = 'Grants Skill: Level 12 Arctic Armour', shown = X.baseImplicitHTML(line, skill + ' (implicit)\r\n');
  assert.ok(shown.includes(skill)); assert.doesNotMatch(shown, /Herald of Ash|details/);
  assert.match(X.baseImplicitHTML(line, skill + '\nGrants Skill: Level 7 Herald of Ash'), /possible skills/);
  assert.equal(X.baseImplicitHTML('<script>'), '<div class="ip-own">&lt;script&gt;</div>');
});
