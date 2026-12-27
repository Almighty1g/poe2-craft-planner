'use strict';
// Live prices from poe.ninja, read by the main process (and by tests, with a fake fetch).
// The endpoint is not a documented public API, so everything it returns is checked before use, results are
// cached on disk, requests are spaced out, and a refusal (403/429) stops all requests for hours.
const fs = require('node:fs');
const BASE = 'https://poe.ninja/poe2/api';
const CATEGORIES = ['Currency', 'Ritual', 'Essences', 'Abyss', 'Runes', 'SoulCores', 'Idols', 'Breach', 'Delirium', 'Expedition', 'Verisium'];
const FRESH_MS = 60 * 60 * 1000;         // automatic refresh: at most hourly per league
const BUTTON_MS = 5 * 60 * 1000;         // the button may refresh sooner, but not in a burst
const RETRY_MS = 5 * 60 * 1000;          // wait after an ordinary failure
const REFUSED_MS = 6 * 60 * 60 * 1000;   // wait after 403/429
const LEAGUES_MS = 24 * 60 * 60 * 1000;
const GAP_MS = 700, TIMEOUT_MS = 15000, MAX_PRICE_EX = 1e9;
const DEFAULT_LEAGUES = ['Conquerors of Wraeclast', 'HC Conquerors of Wraeclast', 'Standard', 'Hardcore'];

const goodNumber = n => typeof n === 'number' && Number.isFinite(n) && n > 0;
const goodName = s => typeof s === 'string' && s.length > 0 && s.length <= 80 && /^[\p{L}\p{N}][\p{L}\p{N} '’:,()-]*$/u.test(s);

class Refused extends Error {}

// One category → {prices:{name: Exalted}, rates:{divine, chaos}} with rates in Exalted. Throws on an unknown format.
// The feed quotes every line in core.primary, and core.rates says how many of each other currency one of it buys. For the
// challenge league that is Divine (rates: Exalted and Chaos per Divine). For Standard it is Exalted (rates: Divine and Chaos
// per Exalted; every category, seen on 27 December 2026). Any other unit is not taken.
function parseOverview(json) {
  const core = json && json.core;
  if (!core || !Array.isArray(json.lines) || !Array.isArray(json.items)) throw Error('unknown price format');
  if (!json.lines.length) return {prices: {}, traded: {}, rates: null};
  const per = core.rates || {}, inEx = core.primary === 'exalted' ? 1 : core.primary === 'divine' ? per.exalted : NaN;   // Exalted for one of the unit
  const divine = core.primary === 'divine' ? inEx : inEx / per.divine, chaos = inEx / per.chaos;                          // one Divine, one Chaos, in Exalted
  if (!goodNumber(inEx) || !goodNumber(divine) || !goodNumber(chaos)) throw Error('unknown price format');
  const names = new Map();
  for (const it of json.items) if (it && typeof it.id === 'string' && goodName(it.name)) names.set(it.id, it.name);
  const prices = {}, traded = {};
  for (const line of json.lines) {
    if (!line || !names.has(line.id) || !goodNumber(line.primaryValue)) continue;
    const ex = line.primaryValue * inEx;
    if (!goodNumber(ex) || ex > MAX_PRICE_EX) continue;
    prices[names.get(line.id)] = ex;
    // The feed gives the value traded, in the same unit. Over the price that is roughly how many changed hands.
    if (goodNumber(line.volumePrimaryValue)) traded[names.get(line.id)] = line.volumePrimaryValue / line.primaryValue;
  }
  if (!Object.keys(prices).length) throw Error('no usable prices');
  return {prices, traded, rates: {divine, chaos}};
}

function parseLeagues(json) {
  if (!json || !Array.isArray(json.economyLeagues)) throw Error('unknown league format');
  const names = json.economyLeagues.filter(l => l && l.isPrivate !== true && goodName(l.name)).map(l => l.name);
  if (!names.length) throw Error('no leagues');
  return [...new Set(names)];
}

function createPriceSource({fetch, cacheFile, now = Date.now, sleep = ms => new Promise(r => setTimeout(r, ms)), userAgent}) {
  let state = {version: 1, refusedUntil: 0, leagues: null, prices: {}};
  try {
    const saved = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    if (saved && saved.version === 1 && saved.prices && typeof saved.prices === 'object') state = {...state, ...saved};
  } catch (e) { /* no cache yet, or unreadable: start empty */ }
  const save = () => { try { fs.writeFileSync(cacheFile, JSON.stringify(state)); } catch (e) { /* prices still work this session */ } };
  const failedAt = {};
  // One queue for all requests, so two callers can never hit the site at once.
  let queue = Promise.resolve();
  const inTurn = fn => { const run = queue.then(fn, fn); queue = run.catch(() => {}); return run; };
  const age = ts => { const a = now() - ts; return a >= 0 ? a : Infinity; };   // a clock set back must not freeze the cache

  async function get(url) {
    const r = await fetch(url, {headers: {'Accept': 'application/json', 'User-Agent': userAgent}, signal: AbortSignal.timeout(TIMEOUT_MS)});
    if (r.status === 403 || r.status === 429) {
      state.refusedUntil = now() + REFUSED_MS; save();
      throw new Refused('poe.ninja refused the request (' + r.status + ')');
    }
    if (!r.ok) throw Error('HTTP ' + r.status);
    return r.json();
  }
  const refused = () => state.refusedUntil > now() && state.refusedUntil <= now() + REFUSED_MS;
  const reply = (league, extra = {}) => {
    const saved = state.prices[league];
    return {league, byName: saved ? saved.byName : {}, times: saved ? saved.times : {}, traded: saved && saved.traded ? saved.traded : {}, rates: saved ? saved.rates : {}, ts: saved ? saved.ts : 0, ...extra};
  };

  function prices(league, {force = false} = {}) {
    return inTurn(async () => {
      if (!goodName(league)) return {error: 'bad league'};
      const saved = state.prices[league];
      if (saved && age(saved.ts) < (force ? BUTTON_MS : FRESH_MS)) return reply(league, {cached: true});
      if (refused()) return reply(league, {error: 'refused', retryAt: state.refusedUntil});
      if (failedAt[league] && age(failedAt[league]) < RETRY_MS) return reply(league, {error: 'failed', retryAt: failedAt[league] + RETRY_MS});
      // Prices a failed category can't refresh keep their old value AND their old time.
      const byName = {...(saved && saved.byName)}, times = {...(saved && saved.times)}, traded = {...(saved && saved.traded)}, missed = [];
      let rates = null, stop = null;
      for (const [i, type] of CATEGORIES.entries()) {
        if (i) await sleep(GAP_MS);
        try {
          const got = parseOverview(await get(`${BASE}/economy/exchange/current/overview?league=${encodeURIComponent(league)}&type=${type}`));
          for (const [name, ex] of Object.entries(got.prices)) { byName[name] = ex; times[name] = now(); if (got.traded[name]) traded[name] = got.traded[name]; else delete traded[name]; }
          if (type === 'Currency') rates = got.rates;
        } catch (e) {
          missed.push(type);
          if (e instanceof Refused) { stop = 'refused'; break; }
        }
        if (type === 'Currency' && !rates) { stop = 'failed'; break; }   // without the core list the rest means little
      }
      if (rates) {
        state.prices[league] = {byName, times, traded, rates, ts: now()}; save();
        return reply(league, {missed, ...(stop ? {error: stop, retryAt: state.refusedUntil} : {})});
      }
      failedAt[league] = now();
      return reply(league, {error: stop || 'failed', retryAt: stop === 'refused' ? state.refusedUntil : now() + RETRY_MS});
    });
  }

  // Same shape the league picker always used. Falls back to the last good list, then to the built-in one.
  function leagues() {
    return inTurn(async () => {
      if (!(state.leagues && age(state.leagues.ts) < LEAGUES_MS) && !refused()) {
        try { state.leagues = {names: parseLeagues(await get(`${BASE}/data/index-state`)), ts: now()}; save(); } catch (e) { /* keep the old list */ }
      }
      const names = state.leagues ? state.leagues.names : DEFAULT_LEAGUES;
      return names.map((Value, i) => ({Value, IsCurrent: i === 0}));
    });
  }
  return {prices, leagues};
}
module.exports = {createPriceSource, parseOverview, parseLeagues, CATEGORIES, FRESH_MS, BUTTON_MS, RETRY_MS, REFUSED_MS, DEFAULT_LEAGUES};
