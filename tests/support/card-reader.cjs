'use strict';
// A player with the item in hand who knows nothing but the cards. What a card says about mod levels is read here from its words and
// held against the real mods. So a card that also fits an item which needs another step is found out, and so is one that names
// another mod than the one Omen of Whittling takes.
// cardReader(E, plan): find(item, id): the cards that fit a real item (id: its position in the plan); unasked(item): its plain mods
// that nobody asked for; takes(card): what the card says will go, {names, either, below, others}.
module.exports = function cardReader(E, plan) {
  const {solverMask, solverPositionData, simSatisfies, modLevel, V} = E.context, S = plan.solution, {M, C} = S, cards = V.planCards(plan), short = V.pvShort(plan);
  // Names of mods hold commas and "and" of their own: each becomes a sign before a text is taken apart.
  const known = [...M.T, ...M.btypes].map(x => x.name).filter(Boolean).sort((a, b) => b.length - a.length), veil = text => known.reduce((t, name, i) => t.split(name).join(`§${i}§`), text);
  const strange = text => { throw Error(`words about levels that this reader does not know: ${text}`); };

  // The mods the levels are about, each with its level and every way a card may call it. (Not the crafted, desecrated and fractured ones.)
  function unasked(item) {
    const mods = item.mods.filter(m => !m.fractured && !m.crafted && !m.des && !m.unrevealed && !m.mark && !M.T.some(t => simSatisfies(m, t.flat)));
    const kinds = mods.map(m => { const named = M.mustGo.get(m.id), mask = solverMask(M, m); return named != null ? `“${M.btypes[named].name}”` : mask ? `mods in the way of ${mask.map(i => M.T[i].name).join(' and ')}` : `other ${m.type}es`; });
    return mods.map((m, k) => {
      const kind = kinds[k], many = kinds.filter(x => x === kind).length > 1, one = kind.replace(/^mods/, 'mod').replace(/^other (prefix|suffix)es$/, 'other $1'), mask = solverMask(M, m), low = mask && mask.length === 1 && M.T[mask[0]];
      const names = kind.startsWith('“') ? [kind] : many ? [`one of the ${kind}`] : [`the ${one}`, ...(low && m.id === low.id && m.ti === low.tier + 1 ? [`the mod one tier short of ${low.name}`] : [])];
      return {mod: m, level: modLevel(C, m), kind: veil(kind), names: names.map(veil)};
    });
  }
  const within = (level, span) => { const [, below, from, a, b] = /^(?:below (\d+)|(\d+) or higher|(\d+) to (\d+))$/.exec(span) || strange(span); return below ? level < +below : from ? level >= +from : level >= +a && level <= +b; };
  const spans = text => text.replace(/ or higher/g, ' OR HIGHER').split(' or ').map(x => x.replace(' OR HIGHER', ' or higher')), anyOf = (level, text) => spans(text).some(span => within(level, span));
  // What is not counted: a card has to say so wherever it speaks of "the lowest", "both" or "all".
  const uncounted = item => [...new Set(item.mods.filter(m => !m.mark && !m.unrevealed && !M.T.some(t => simSatisfies(m, t.flat))).flatMap(m => m.crafted ? 'crafted' : m.des ? 'desecrated' : m.fractured ? 'fractured' : []))];
  const called = (u, name) => u.names.includes(name.replace(/ that (?:isn't|aren't) [a-z ]+$/, ''));

  // Do the words of a card about levels (one of several, each on its own) fit these mods?
  function fits(words, mods, odd) {
    if (odd.length && mods.length > 1) { const said = /^(?:the lowest that isn't ([a-z ]+): |leaving out the ([a-z ]+) ones?, )/.exec(words) || strange(`${words} (beside a ${odd} one)`); if (odd.some(kind => !(said[1] || said[2]).includes(kind))) strange(words); if (said[2]) words = words.slice(said[0].length); }
    const low = Math.min(...mods.map(u => u.level)), least = mods.filter(u => u.level === low), pair = f => mods.length === 2 && (f(mods[0], mods[1]) || f(mods[1], mods[0])); let m;
    if (mods.length === 1 && (m = /^(?:(.+): )?mod level ([^:]+)$/.exec(words))) return (!m[1] || /^the one that isn't /.test(m[1]) || called(mods[0], m[1])) && anyOf(low, m[2]);
    // (Two that are equally low are both "the lowest": a card that names only one of them is not about this item.)
    if ((m = /^the lowest(?: that isn't [a-z ]+)?: (.+)$/.exec(words))) return m[1].split('; or ').some(part => {
      const [, who, levels] = /^(.*?)(?:, )?(?:mod level (.+))?$/.exec(part);
      return (!who || who === 'any of them' || (who === 'either one' && mods.length === 2) || least.every(u => who.split(' or ').some(name => called(u, name)))) && (!levels || anyOf(low, levels)); });
    return words.split('; or ').some(part => {
      if ((m = /^(both|all) mod level ([^:]+)$/.exec(part))) return (m[1] === 'both') === (mods.length === 2) && mods.every(u => within(u.level, m[2]));
      if ((m = /^one mod level (.+), the other (.+)$/.exec(part))) return pair((a, b) => within(a.level, m[1]) && within(b.level, m[2]));
      if ((m = /^mod level ([^:]+): (only )?(.+?)(?:, (\d+) in all)?(, none lower)?((?:; (?:(?:all|\d+ of the \d+) below|below \d+:) .+)?)$/.exec(part))) {
        const inside = mods.filter(u => within(u.level, m[1])), left = new Set(inside);
        const there = m[3].split(/, | and (?=the |at least |other |mods |“|\d)/).every(name => {
          const [, some, kind] = /^(\d+|at least one) of the (.+)$/.exec(name) || (mods.some(u => u.kind === name && !u.kind.startsWith('“')) ? [0, 'at least one', name] : []), mine = inside.filter(u => some ? u.kind === kind : called(u, name)); mine.forEach(u => left.delete(u));
          return !some ? mine.length === 1 : some === 'at least one' ? mine.length > 0 : mine.length === +some; });
        return there && !left.size && !(m[2] && inside.length === mods.length) && (!m[4] || inside.length === +m[4]) && (!m[5] || low >= parseInt(m[1], 10))
          && m[6].split('; ').filter(Boolean).every(x => { let y;
            if ((y = /^below (\d+): (.+)$/.exec(x))) {      // which ones: every kind that is named with its number, and no other mod
              const low = mods.filter(u => u.level < +y[1]), left = new Set(low); return y[2].split(/, | and (?=the |both |all |other |mods |“|\d)/).every(name => { const [, how, kind] = /^(both|all \d+|\d+ of the \d+) ((?:other|mods) .+)$/.exec(name) || [], mine = low.filter(u => kind ? u.kind === kind : called(u, name)); mine.forEach(u => left.delete(u));
                const [n, of] = !kind ? [1, 1] : how === 'both' ? [2, 2] : /^all/.test(how) ? [+how.slice(4), +how.slice(4)] : how.split(' of the ').map(Number); return mine.length === n && (!kind || mods.filter(u => u.kind === kind).length === of); }) && !left.size; }
            const [, all, n, of, below] = /^(?:(all)|(\d+) of the (\d+)) below (\d+)$/.exec(x) || strange(x), count = mods.filter(u => u.level < +below).length; return all ? count === mods.length : count === +n && mods.length === +of; });
      }
      if ((m = /^(.+?): mod level (.+?), (.+): ([^:]+)$/.exec(part))) return pair((a, b) => called(a, m[1]) && within(a.level, m[2]) && called(b, m[3]) && within(b.level, m[4]));
      return strange(part);
    });
  }
  // How many mods a card says are on the item beside the wanted ones. (Of the words about levels it has none yet.)
  function counted(text) {
    let n = 0; const rest = text.replace(/((?:§\d+§(?:, | and )?)+) \(marked to remove\)/g, (all, names) => { n += names.match(/§\d+§/g).length; return ''; }).replace(/ \((?:crafted|desecrated|fractured|\d+ [^)]*)\)/g, '')
      .replace(/(an?|\d+) (?:mods? in the way of (?:ones? you want|§\d+§(?:(?:, | and )§\d+§)*)|mod one tier short of §\d+§|other (?:prefix|suffix)(?:es)?|(?:[A-Z][a-z]+ )?Forgemarks? (?:in place of (?:a )?(?:prefix|suffix)(?:es)?|on §\d+§)|unrevealed desecrated (?:mod|(?:prefix|suffix) that can't be the one you want))/g, (all, many) => { n += /^an?$/.test(many) ? 1 : +many; return ''; })
      .replace(/the Mark of the Abyssal Lord \(a (?:prefix|suffix)\)/, () => { n++; return ''; }).replace(/nothing else/, '');
    if (/[^, and]/.test(rest)) throw Error(`words about an item that this reader does not know: ${text} (${rest})`); return n;
  }
  function find(item, id) {
    const position = solverPositionData(M, S.states[id]); if (position.dead) return cards.filter(c => c.position.dead);
    const heading = V.pvItem({position}), mods = unasked(item), reads = [true, false].map(named => veil(V.pvExtras(V.planNamed(M, position), named, short.get(id))));
    const more = item.mods.filter(m => m.mark || m.unrevealed || !M.T.some(t => simSatisfies(m, t.flat))).length; for (const text of reads) if (counted(text) !== more) throw Error(`"${text}" speaks of ${counted(text)} more mods, and the item has ${more}: ${item.mods.map(m => m.name || m.mark || 'hidden').join(' | ')}`);
    // (The words about levels stand in brackets after what is on the item, or inside the brackets it ends with.)
    const said = (words, own) => words === own ? null : words.startsWith(own + ' (') && words.endsWith(')') ? words.slice(own.length + 2, -1) : own.endsWith(')') && words.startsWith(own.slice(0, -1) + '; ') ? words.slice(own.length + 1, -1) : undefined;
    return cards.filter(c => !c.position.dead && V.pvItem(c) === heading && (c.any || c.extras.some(text => { const words = veil(text); return reads.some(own => { const levels = said(words, own); return levels === null || (levels !== undefined && !/^\d|^(crafted|desecrated|fractured)/.test(levels) && fits(levels, mods, uncounted(item))); }); })));
  }
  function takes(card) {
    const [, who, either, below, others] = /Here that is (.+?)(, whichever is lower)?\. (?:Its level is below (\d+), and your mods that could go are all level (\d+) or higher|None of your mods can go)\./.exec(veil(V.pvWhy(card))) || strange(V.pvWhy(card));
    return {names: who.split(/, or | or (?=the |one of |“)/).map(x => x.replace(/ that (?:isn't|aren't) [a-z ]+$/, '')), either: !!either, below: below && +below, others: others && +others};
  }
  return {cards, find, unasked, takes};
};
