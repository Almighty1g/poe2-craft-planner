#!/usr/bin/env python3
"""
Regenerate data.js for the PoE2 Craft Planner from Craft of Exile's live dataset.

Run this whenever PoE2 gets a patch and the mods/weights change:
    python3 build_data.py

It downloads Craft of Exile's PoE2 data file, extracts every gear base's
prefix/suffix pool (with real spawn weights, tiers, tags and Essence mappings),
and writes data.js — which index.html loads. No API key needed.

Without the network, from a copy of that data file saved earlier:
    python3 build_data.py --source poec_data.json --as-of 2026-12-23
The Time-Lost jewels (which come from poe2db) are then carried over from the
data.js that is already there. --as-of is the day the copy was downloaded; it
goes into the first line of data.js.

What the Liquid Emotions add to jewels is not in Craft of Exile's file. It comes
from renderer/client-facts.js (side and family of each outcome, from the game
client) and is matched to the jewel's own modifiers here.

What only an essence or alloy gives is held against the same facts (fix_essences):
Craft of Exile's file has a few of these as they were before patch 1.0. And what the
client's table gives a base that the file does not have at all is added from there
(add_essences). To apply both to the data.js that is already there, without a download:
    python3 build_data.py --again
"""
import argparse, datetime, json, os, re, urllib.request

URL = "https://www.craftofexile.com/json/poe2/main/poec_data.json"
UA = "poe2-craft-planner/1.7 (+https://github.com/Almighty1g/poe2-craft-planner)"  # honest, identifiable client
GEAR_GROUPS = {"1", "2", "3", "4", "5", "6", "7", "8"}  # jewellery, body, boots, helmets, gloves, 1h, 2h, offhand
JEWEL_GROUP = "9"   # Emerald / Ruby / Sapphire — capped at 2 prefix + 2 suffix; 5th mod via Vaal corruption
# Desecrated mods (Well of Souls) live in mgroup "10"; faction is a special mtype id.
DESEC_MGROUP = "10"
ESSENCE_MGROUP = "13"   # modifiers that only an essence or alloy gives
# One modifier level in Craft of Exile's file differs from the game client's own table (patch 1.0.0.5.3, table
# EssenceMods): the modifier of Essence of the Breach has modifier level 72 there, 1 here. The client's figure is
# used. (The 188 other essence and alloy outcomes that could be compared agree on level and side.)
LEVEL_FIX = {"EssenceBreach": 72}
FACTION_MTYPE = {"39": "Amanamu", "40": "Kurgal", "41": "Ulaman"}  # defensive / ailment / offensive

# Perfect and corrupted essences work on a Rare item: they remove a random modifier and add their own ("r"). Alloys work like Perfect
# essences ("Removes a random modifier and augments a Rare item with a new guaranteed modifier") and are stored with them. Every other
# essence upgrades a Magic item to Rare ("u").
REPLACE_ESS = {"Essence of Delirium", "Essence of Horror", "Essence of Hysteria",
               "Essence of Insanity", "Essence of the Abyss", "Essence of the Breach",
               # patch 1.0.1; their own text: "Removes a random modifier and augments a Rare Caster Weapon / Martial Weapon with a new guaranteed modifier"
               "Essence of the Sanguar", "Bloodbound Essence"}
def essence_kind(name): return "r" if (name.startswith("Perfect ") or name in REPLACE_ESS or name.endswith(" Alloy")) else "u"

def truthy(x): return str(x) in ("1", "true", "True")

def fetch():
    req = urllib.request.Request(URL, headers={"User-Agent": UA})
    raw = urllib.request.urlopen(req, timeout=90).read().decode("utf-8")
    return json.loads(raw[raw.index("{"):])           # strip the "poecd=" JS wrapper

def fmt(v):
    def n(x):
        x = float(x); return str(int(x)) if x == int(x) else str(x)
    if isinstance(v, list):
        return n(v[0]) if len(v) == 1 else f"{n(v[0])}–{n(v[1])}"
    return n(v)

def fill(name, nvalues):
    try: vals = nvalues if isinstance(nvalues, list) else json.loads(nvalues)
    except Exception: vals = []
    i = 0
    def repl(_):
        nonlocal i
        s = fmt(vals[i]) if i < len(vals) else "#"; i += 1; return s
    return re.sub(r"#", repl, name)

def build(d):
    mind = d["modifiers"]["ind"]; mseq = d["modifiers"]["seq"]
    mod = lambda mid: mseq[mind[str(mid)]] if str(mid) in mind else None
    mtype_name = {m["id_mtype"]: m["name_mtype"] for m in d["mtypes"]["seq"]}
    tiers = d["tiers"]; basemods = d["basemods"]

    # Essence outcomes per (base, mod): every essence that can put this mod on this base, with the
    # exact mod level it rolls at, whether it upgrades Magic→Rare ("u") or removes a random mod on a
    # Rare and replaces it ("r": Perfect + corrupted essences), and whether the outcome is one of
    # several random alternatives (e.g. Essence of the Infinite = Str OR Dex OR Int). (essence_kind:
    # alloys are kind "r" too.)
    essmap = {}; level_fix = {}
    for e in d["essences"]["seq"]:
        nm = e.get("name_essence") or ""; t = e.get("tiers")
        if not t: continue
        kind = essence_kind(nm)
        try: tj = json.loads(t) if isinstance(t, str) else t
        except Exception: continue
        for base_id, arr in (tj or {}).items():
            for grp in (arr or []):
                alts = len([x for x in grp if x.get("mod")]) > 1
                for entry in grp:
                    mid = entry.get("mod")
                    if not mid: continue
                    essmap.setdefault((str(base_id), str(mid)), []).append(
                        {"n": nm, "lvl": LEVEL_FIX.get(entry.get("id"), int(float(entry.get("ilvl") or 0))), "kind": kind, "alt": alts})
                    if entry.get("id") in LEVEL_FIX: level_fix[(str(base_id), str(mid))] = LEVEL_FIX[entry.get("id")]

    def as_int(x):
        try: return int(float(x))
        except Exception: return 0

    bases = [b for b in d["bases"]["seq"]
             if str(b.get("id_bgroup")) in (GEAR_GROUPS | {JEWEL_GROUP}) and not truthy(b.get("is_legacy"))]
    out = {}
    for b in bases:
        bid = str(b["id_base"]); mods = []; seen = set()
        for mid in basemods.get(bid, []):
            m = mod(mid)
            if not m or m.get("affix") not in ("prefix", "suffix") or m.get("id_mgroup") not in ("1", DESEC_MGROUP, ESSENCE_MGROUP):
                continue
            # A modifier that only an essence or alloy gives (it never rolls: its weight is 0) is kept for the
            # bases where one of them gives it, and marked essOnly.
            ess_only = m.get("id_mgroup") == ESSENCE_MGROUP
            if ess_only and (bid, str(mid)) not in essmap: continue
            tl = tiers.get(str(mid), {}).get(bid)
            if not tl or mid in seen: continue
            # Build the full tier ladder, best (highest ilvl) first = T1.
            ladder = sorted(tl, key=lambda t: as_int(t.get("ilvl")), reverse=True)
            tiers_out = []
            for idx, t in enumerate(ladder):
                w = as_int(t.get("weighting"))
                if ess_only: w = 0
                elif w <= 0: continue
                tiers_out.append({"t": f"T{idx+1}", "ilvl": level_fix.get((bid, str(mid)), as_int(t.get("ilvl"))),
                                  "weight": w, "val": fill(m["name_modifier"], t.get("nvalues"))})
            if not tiers_out: continue
            seen.add(mid)
            mtids = (m.get("mtypes") or "").split("|")
            tags = [mtype_name.get(t, "").lower() for t in mtids if t in mtype_name]
            # Keep EVERY mod group: a mod in ["Strength","Dexterity"] conflicts with both families.
            try: groups = [g for g in (json.loads(m.get("modgroups") or "[]") or []) if g]
            except Exception: groups = []
            # Essence outcomes → the ladder tier they actually produce (index into tiers_out; None if
            # the essence rolls a value that isn't one of the natural tiers).
            ess = []
            for o in essmap.get((bid, str(mid)), []):
                ti = next((i for i, t in enumerate(tiers_out) if t["ilvl"] == o["lvl"]), None)
                ess.append({**o, "ti": ti})
            entry = {"id": mid, "name": m["name_modifier"], "type": m["affix"], "groups": groups,
                     "tags": tags, "tiers": tiers_out}
            if ess: entry["ess"] = ess
            if ess_only: entry["essOnly"] = True
            if m.get("id_mgroup") == DESEC_MGROUP:           # desecrated (Well of Souls) mod
                entry["des"] = True
                fac = next((FACTION_MTYPE[t] for t in mtids if t in FACTION_MTYPE), None)
                entry["faction"] = fac
            mods.append(entry)
        if len(mods) >= 6:
            # sort prefixes first, then by the top tier's spawn weight (commonness)
            mods.sort(key=lambda x: (x["type"] != "prefix", -x["tiers"][0]["weight"]))
            out[bid] = {"name": b["name_base"], "mods": mods}
            if str(b.get("id_bgroup")) == JEWEL_GROUP:
                out[bid]["jewel"] = True
    return {k: out[k] for k in sorted(out, key=lambda k: out[k]["name"])}

# ---- Time-Lost (rare timeless) jewels — Craft of Exile lacks them, so pull from poe2db ----
import html as _html
PO2DB_TL = ["Time-Lost_Emerald", "Time-Lost_Sapphire", "Time-Lost_Ruby", "Time-Lost_Diamond"]

def _extract_array(h, key):
    i = h.find('"%s":[' % key)
    if i < 0: return None
    start = h.index('[', i); depth = 0; instr = False; esc = False
    for j in range(start, len(h)):
        c = h[j]
        if instr:
            if esc: esc = False
            elif c == '\\': esc = True
            elif c == '"': instr = False
        else:
            if c == '"': instr = True
            elif c == '[': depth += 1
            elif c == ']':
                depth -= 1
                if depth == 0: return h[start:j + 1]
    return None

def _clean_tl(s):
    s = re.sub(r'<span class="ndash">[^<]*</span>', '-', s)
    s = re.sub(r'<[^>]+>', '', s)
    s = _html.unescape(s)
    s = re.sub(r'\s+', ' ', s).strip()
    s = re.sub(r'\s*local jewel effect.*$', '', s)   # strip hidden radius metadata
    s = re.sub(r'\s*\[\d+\]\s*$', '', s)
    return s

def fetch_timeless():
    def ai(x):
        try: return int(float(x))
        except Exception: return 1
    out = {}
    for slug in PO2DB_TL:
        try:
            req = urllib.request.Request("https://poe2db.tw/us/" + slug,
                headers={"User-Agent": UA, "Accept-Language": "en-US,en;q=0.9"})
            h = urllib.request.urlopen(req, timeout=60).read().decode("utf-8", "ignore")
            arr = _extract_array(h, "normal")
            if not arr:
                print(f"  {slug}: no mod data, skipped"); continue
            mods = json.loads(arr)
            mlist = []
            for i, m in enumerate(mods):
                val = _clean_tl(m.get("str", ""))
                if not val: continue
                typ = "prefix" if str(m.get("ModGenerationTypeID")) == "1" else "suffix"
                fams = [f for f in (m.get("ModFamilyList") or []) if f]
                mlist.append({"id": f"{slug}_{i}", "name": val, "type": typ, "tags": [], "groups": fams,
                              "jewel": True,
                              "tiers": [{"t": "T1", "ilvl": ai(m.get("Level")),
                                         "weight": max(1, ai(m.get("DropChance"))), "val": val}]})
            if len(mlist) >= 4:
                mlist.sort(key=lambda x: (x["type"] != "prefix", -x["tiers"][0]["weight"]))
                out[slug] = {"name": slug.replace("_", " "), "mods": mlist, "jewel": True, "timeless": True}
                print(f"  + {slug.replace('_',' ')}: {len(mlist)} mods")
        except Exception as e:
            print(f"  {slug}: failed ({e})")
    return out


# ---- Liquid Emotions: what each adds to a jewel ----
# The client's table names the side and the modifier family of every outcome. On most jewels one modifier of that side
# has exactly that family: that is the one. These are the outcomes for which that does not settle it, with the text the
# game shows (patch 1.0): modifiers the jewel cannot roll, and the larger radius of the Time-Lost jewels, of which two
# modifiers share a family.
EMOTION_TEXT = {
    ("Liquid Disgust", "Emerald"): "Recover 1–2% of maximum Life on Kill",
    ("Potent Liquid Melancholy", "Ruby"): "Debilitate Enemies on Hit while you have an Emerald and a Sapphire socketed in your tree",
    ("Potent Liquid Melancholy", "Emerald"): "Blind Enemies on Hit while you have a Ruby and a Sapphire socketed in your tree",
    ("Potent Liquid Melancholy", "Sapphire"): "Inflict Elemental Exposure on Hit while you have a Ruby and an Emerald socketed in your tree",
    ("Ancient Liquid Disgust", "Time-Lost Emerald"): "Notable Passive Skills in Radius also grant Recover 1% of maximum Life on Kill",
    ("Ancient Concentrated Liquid Isolation", "Time-Lost Ruby"): "Increases and Reductions to Cold and Lightning Damage in Radius are transformed to apply to Fire Damage",
    ("Ancient Concentrated Liquid Isolation", "Time-Lost Emerald"): "Increases and Reductions to Cold and Fire Damage in Radius are transformed to apply to Lightning Damage",
    ("Ancient Concentrated Liquid Isolation", "Time-Lost Sapphire"): "Increases and Reductions to Fire and Lightning Damage in Radius are transformed to apply to Cold Damage",
    ("Ancient Potent Liquid Ferocity", "Time-Lost Ruby"): "Notable Passive Skills in Radius also grant +(5-7)% to Fire Resistance",
    ("Ancient Potent Liquid Ferocity", "Time-Lost Emerald"): "Notable Passive Skills in Radius also grant +(5-7)% to Lightning Resistance",
    ("Ancient Potent Liquid Ferocity", "Time-Lost Sapphire"): "Notable Passive Skills in Radius also grant +(5-7)% to Cold Resistance",
    ("Ancient Potent Liquid Ferocity", "Time-Lost Diamond"): "Notable Passive Skills in Radius also grant +(4-5)% to Chaos Resistance",
    **{("Ancient Potent Liquid Melancholy", "Time-Lost " + c): "Upgrades Radius to Large25% reduced Effect of Small Passive Skills in Radius"
       for c in ("Ruby", "Emerald", "Sapphire", "Diamond")},
}

def client_facts():
    js = open(os.path.join("renderer", "client-facts.js"), encoding="utf-8").read()
    return json.loads(js[js.index("= {") + 2:js.rindex(";")])

def add_emotions(data):
    """Note on every jewel modifier which Liquid Emotion adds it, and add the modifiers only an emotion gives."""
    emotions = client_facts()["emotions"]
    for b in data.values():
        if not b.get("jewel"): continue
        colour = b["name"].replace("Time-Lost ", "")
        # (Time-Lost jewels are carried over from the data.js already there: what an earlier run added is made again.)
        b["mods"] = [m for m in b["mods"] if not m["id"].startswith("emotion_")]
        for m in b["mods"]: m.pop("ess", None)
        for name, e in emotions.items():
            if (e["on"] == "Time-Lost") != bool(b.get("timeless")) or colour not in e: continue
            # Potent Liquid Ferocity and the two Contempts add one of two modifiers; they are not modelled.
            if len(e[colour]) != 1: continue
            (side, family), = e[colour].items()
            families, text = family.split(" + "), EMOTION_TEXT.get((name, b["name"]))
            hits = [m for m in b["mods"] if m["type"] == side and not m.get("des") and set(m["groups"]) == set(families)
                    and (text is None or m["tiers"][0]["val"] == text)]
            if len(hits) > 1 or (not hits and text is None):
                raise SystemExit(f"{name} on {b['name']}: {len(hits)} modifiers fit; add its text to EMOTION_TEXT")
            if not hits:
                hits = [{"id": "emotion_" + name.replace(" ", ""), "name": re.sub(r"\d+(–\d+)?", "#", text) if not b.get("timeless") else text,
                         "type": side, "tags": [], "groups": families, "tiers": [{"t": "T1", "ilvl": 1, "weight": 0, "val": text}], "essOnly": True}]
                b["mods"] += hits
            hits[0].setdefault("ess", []).append({"n": name, "lvl": 1, "kind": "r", "alt": False, "ti": 0, "emotion": True})
        b["mods"].sort(key=lambda x: (x["type"] != "prefix", -x["tiers"][0]["weight"]))
    return data


# ---- Modifiers that only an essence or alloy gives ----
def client_classes(name):
    """The client's item classes that one of Craft of Exile's bases stands for."""
    if re.match(r"Emerald|Ruby|Sapphire|Time-Lost ", name): return ["Jewels"]
    if re.match(r"Body Armour|Grasping Mail", name): return ["Body Armours"]
    if name.startswith("Shield"): return ["Tower Shields", "Bucklers", "Targes", "Crest Shields"]
    for start in ("Boots", "Gloves", "Helmet"):
        if name.startswith(start): return [start if start.endswith("s") else start + "s"]
    if name == "Focus": return ["Foci"]
    if name == "Warstaff": return ["Quarterstaves"]
    if name.endswith("Staff"): return ["Staves"]
    if name.endswith("Wand"): return ["Wands"]
    return [name + "s"]

def client_outcomes(essences, essence, name):
    """What this essence or alloy adds to this base, by the client: a set of (side, modifier level, families, ranges of its values)."""
    out = set()
    for classes, adds in essences.get(essence, {}).items():
        if not set(client_classes(name)) & set(classes.split(", ")): continue
        for a in ([adds] if isinstance(adds, str) else adds):
            side, level, rest = a.split(" ", 2)
            families, values = rest.split(": ")
            out.add((side, int(level), frozenset(families.split(" + ")), tuple(values.split(", "))))
    return out

def values_in(name, text):
    """The numbers of a modifier's text, one for each # of its name: "26–31" and "7–11"."""
    found = re.fullmatch("(.+?)".join(re.escape(part) for part in name.split("#")), text)
    if not found: raise SystemExit(f"the text {text!r} is not one of {name!r}")
    return found.groups()

# ---- What the client's table gives a base and Craft of Exile's file does not have ----
# The text of a modifier that only an essence gives and that no base of its class has in the file: (essence, the client's item
# class) -> (text, tags).
# Essence of Hysteria on gloves gives the modifier that an amulet rolls at modifier level 45 (the client's table names that very
# one); gloves themselves cannot roll it. The two essences of patch 1.0.1 are not in the file at all: Essence of the Sanguar is for
# staves and wands, Bloodbound Essence for martial weapons (the client's table; the texts are the game's own).
ESSENCE_TEXT = {
    ("Essence of Hysteria", "Gloves"): ("#% increased Critical Damage Bonus", ["damage", "critical"]),
    **{("Essence of the Sanguar", c): ("Empowered Spells inflict Corrupted Blood on Hit equal to #% of Damage Dealt", []) for c in ("Staves", "Wands")},
    **{("Bloodbound Essence", c): ("Critical Hits with this weapon inflicts Corrupted Blood on Hit equal to #% of Damage Dealt", [])
       for c in ("One Hand Swords", "One Hand Axes", "One Hand Maces", "Two Hand Swords", "Two Hand Axes", "Two Hand Maces", "Spears", "Bows",
                 "Quarterstaves", "Daggers", "Crossbows", "Flails", "Talismans", "Traps")},
}
# The words of a stat, for what an essence gives where the file has the words of another stat with the same numbers (essenceStats in
# client-facts.js). Patch 1.0.0: "The Celestial Alloy now grants 5-8% increased Critical Hit Chance when used on Martial Weapons
# (previously 5-8% increased Attack Speed)." The file still has the old words.
STAT_WORDS = {"accuracy_rating": "+# to Accuracy Rating", "local_critical_strike_chance_+%": "#% increased Critical Hit Chance"}
def words_from_client(b, m):
    """The words by the client's stats. A modifier that gets others is another one: it has an id of its own, and notes which it was
    (changed: the id and the text it had), so that a saved craft that names the old one can say so."""
    facts = client_facts()
    for e in m.get("ess", []):
        for classes, stats in facts["essenceStats"].get(e["n"], {}).items():
            if not set(client_classes(b["name"])) & set(classes.split(", ")) or not all(s in STAT_WORDS for s in stats.split(", ")): continue
            name = ", ".join(STAT_WORDS[s] for s in stats.split(", "))
            if name == m["name"]: continue
            print(f"  words from the client: {e['n']} on {b['name']}: {name!r}, not {m['name']!r}")
            m["changed"] = [m["id"], m["tiers"][0]["val"], e["n"]]
            for t in m["tiers"]: old = iter(values_in(m["name"], t["val"])); t["val"] = re.sub("#", lambda _: next(old), name)
            m["name"], m["id"] = name, "essence_" + e["n"].replace(" ", "")

def right_way_round(data):
    """"increased" where the client's number is negative: the game's own text is then "reduced" (lowers in client-facts.js)."""
    for b in data.values():
        for m in b["mods"]:
            if len(m["groups"]) == 1 and m["groups"][0] in client_facts()["lowers"] and "increased" in m["name"]:
                print(f"  the other way round: {m['name']} on {b['name']}"); m["name"] = m["name"].replace("increased", "reduced")
                for t in m["tiers"]: t["val"] = t["val"].replace("increased", "reduced")
    return data

# An essence with several modifiers gives the one that the base can have. Essence of Enhancement has six in the client's table, one
# for each kind of armour with one or two defences. None of them is for a base with all three, as Grasping Mail is: what the essence
# does there the table does not tell, and it is left out.
NO_OUTCOME = {(grade + "Essence of Enhancement", "Grasping Mail") for grade in ("Lesser ", "", "Greater ")}

def add_essences(data):
    """What an essence or alloy gives a base by the client's table (client-facts.js, essences) and the data does not have. Craft
    of Exile's file has no Lesser, normal or Greater Essence of Sorcery (wands, staves and foci), no Essence of Hysteria on gloves,
    and no essence at all on Grasping Mail. An outcome goes onto the modifier of the base that rolls with that side, those
    families, that modifier level and those values. One that the base cannot roll is a modifier that only the essence gives: it
    is taken from another base of the same class, or from ESSENCE_TEXT. Of an essence with several modifiers a base gets the ones
    it can roll (Essence of the Infinite: the attributes of the base), as in the file. (After fix_essences: what the file has
    wrong is put right first, so that it is not taken for missing.)"""
    essences = client_facts()["essences"]
    def same(m, side, families): return m["type"] == side and set(m["groups"]) == set(families)
    def tier_of(m, level, values):
        for i, t in enumerate(m["tiers"]):
            if t["ilvl"] != level: continue
            if "#" not in m["name"] or sorted(values_in(m["name"], t["val"])) == sorted(values): return i
        return None
    for b in data.values():
        if b.get("jewel"): continue                                 # (what a Liquid Emotion adds: add_emotions)
        peers = [o for o in data.values() if o is not b and not o.get("jewel") and set(client_classes(o["name"])) & set(client_classes(b["name"]))]
        for essence in sorted(essences):
            raw = [a for classes, adds in essences[essence].items() if set(client_classes(b["name"])) & set(classes.split(", "))
                   for a in ([adds] if isinstance(adds, str) else adds)]
            several, entry = len(raw) > 1, lambda level, ti: {"n": essence, "lvl": level, "kind": essence_kind(essence), "alt": len(raw) > 1, "ti": ti}
            for side, level, families, values in sorted(client_outcomes(essences, essence, b["name"]), key=lambda o: (o[0], o[1], sorted(o[2]), o[3])):
                if any(same(m, side, families) and any(e["n"] == essence and e["lvl"] == level for e in m.get("ess", [])) for m in b["mods"]): continue
                said = f"{essence} on {b['name']}"
                rolls = [(m, tier_of(m, level, values)) for m in b["mods"] if not m.get("des") and not m.get("essOnly") and same(m, side, families)]
                rolls = [(m, ti) for m, ti in rolls if ti is not None]
                if len(rolls) > 1: raise SystemExit(f"{said}: more than one modifier of the base fits the client's outcome")
                if rolls and (essence, b["name"]) in NO_OUTCOME:
                    print(f"  not added, the client's table has no modifier for such a base: {said}"); continue
                if rolls:
                    (m, ti), = rolls; m.setdefault("ess", []).append(entry(level, ti))
                    print(f"  added from the client's table: {said}, {m['name']} ({', '.join(values)})"); continue
                # A modifier that only the essence gives. Another base of the class has it in the file, or its text is typed above.
                own = {json.dumps({k: m[k] for k in ("id", "name", "type", "groups", "tags", "tiers")}, sort_keys=True, ensure_ascii=False)
                       for o in peers for m in o["mods"] if m.get("essOnly") and same(m, side, families) and tier_of(m, level, values) is not None
                       and any(e["n"] == essence and e["lvl"] == level for e in m["ess"])}
                if len(own) > 1: raise SystemExit(f"{said}: the other bases of its class have more than one modifier for it")
                if own:
                    made = json.loads(min(own)); made = {k: made[k] for k in ("id", "name", "type", "groups", "tags", "tiers")}
                elif several: continue                              # (one of several, and not one that this base can have)
                elif any((essence, c) in ESSENCE_TEXT for c in client_classes(b["name"])):
                    name, tags = next(ESSENCE_TEXT[(essence, c)] for c in client_classes(b["name"]) if (essence, c) in ESSENCE_TEXT)
                    if name.count("#") != len(values): raise SystemExit(f"{said}: the text {name!r} does not have one # for each value of the client's table")
                    new = iter(values)
                    made = {"id": "essence_" + essence.replace(" ", ""), "name": name, "type": side, "groups": sorted(families), "tags": tags,
                            "tiers": [{"t": "T1", "ilvl": level, "weight": 0, "val": re.sub("#", lambda _: next(new), name)}]}
                else: raise SystemExit(f"{said}: the client's table has {side} {level} {sorted(families)} {values}, the base cannot roll it and no base of its class has it; add its text to ESSENCE_TEXT")
                ti = tier_of(made, level, values); mine = next((m for m in b["mods"] if m["id"] == made["id"] and m.get("essOnly")), None)
                if mine is None: mine = {**made, "ess": [], "essOnly": True}; b["mods"].append(mine)
                mine["ess"].append(entry(level, ti))
                print(f"  added from the client's table: {said}, {made['name']} ({', '.join(values)}), a modifier that only it gives")
        b["mods"].sort(key=lambda x: (x["type"] != "prefix", -x["tiers"][0]["weight"]))
    return data


# ---- Patch 1.0.1 (23 December 2026) ----
# Craft of Exile's file is from before it. The values are those of the client's tables of 1.0.1.2.2, which agree line by line with
# the patch notes: "The values on a number of underperforming offensive jewellery modifiers have been buffed. Existing items can
# be updated by using a Divine Orb". An item that was not updated still has the old range, so a tier keeps it as "was".
# By modifier level: (the range before, the range now).
PATCH_VALUES = {
    "Amulet": {"#% increased Spell Damage": {1: ("9–14", "14–18"), 16: ("15–20", "19–23"), 33: ("21–26", "24–28"), 46: ("27–32", "29–34"), 60: ("33–38", "35–41"), 75: ("39–45", "42–48")}},
    "Ring": {f"#% increased {x} Damage": {8: ("8–12", "12–14"), 16: ("13–17", "15–18"), 33: ("18–22", "19–23"), 46: ("23–28", "24–28")} for x in ("Fire", "Cold", "Lightning", "Chaos")},
}
# The same notes: "The Cast Speed Modifiers on Rings and Amulets now appear 25% more often." "The increased Fire, Cold, Lightning
# and Chaos Damage modifiers on Rings can now roll roughly 50% more often." "The Life Regeneration Modifiers on Rings and Amulets
# now appear 20% less often." The game's own tables hold no weights at all (only whether a modifier can roll), so these three
# sentences are all there is. The weights of the file are multiplied by them, and the modifier is marked (w101: the factor), so
# that a plan which rests on one of them says so.
# How often a modifier appears is not its weight: it also depends on what else can roll. Measured on the pools of item levels 30, 60
# and 82 with these weights: Cast Speed comes 1.25 to 1.27 times as often among the suffixes and Life Regeneration 0.80 to 0.81
# times, which is what the notes say. Each of the four kinds of damage comes 1.38 to 1.40 times as often among a ring's prefixes,
# not 1.5 times: the four grew together, and the pool with them. If the notes mean that each of them appears half as often again,
# their factor would be about 1.65 (1.63 to 1.68 by item level). Which of the two the notes mean is not known; they say "roughly".
# The factor here is the plain reading of the number, and a plan that rolls for one of these says how far off that can be.
# (base, modifier) -> (the weight of its tiers in the file, the factor).
PATCH_WEIGHTS = {("Ring", "#% increased Cast Speed"): (1000, 1.25), ("Amulet", "#% increased Cast Speed"): (800, 1.25),
                 **{("Ring", f"#% increased {x} Damage"): (500, 1.5) for x in ("Fire", "Cold", "Lightning", "Chaos")},
                 ("Ring", "# Life Regeneration per second"): (1000, 0.8), ("Amulet", "# Life Regeneration per second"): (1000, 0.8)}

def patch_1_0_1(data, weights=True):
    """The values and the weights that patch 1.0.1 changed, on the data as Craft of Exile's file has it. Each is held against what the
    file had before: if it has something else, the file has moved on and this table has to be looked at again."""
    for b in data.values():
        for m in b["mods"]:
            if m.get("des") or m.get("essOnly"): continue
            values = PATCH_VALUES.get(b["name"], {}).get(m["name"])
            for t in m["tiers"] if values else []:
                if t["ilvl"] not in values: continue
                old, new = (m["name"].replace("#", v) for v in values[t["ilvl"]])
                if t["val"] == old: print(f"  patch 1.0.1: {m['name']} on {b['name']}, level {t['ilvl']}: {new!r}, was {old!r}")
                elif t["val"] != new: raise SystemExit(f"{m['name']} on {b['name']}, level {t['ilvl']}: the file has {t['val']!r}, neither the value before patch 1.0.1 nor the one after")
                t["val"], t["was"] = new, old
            if values and any(t["ilvl"] not in values and "was" in t for t in m["tiers"]): raise SystemExit(f"{m['name']} on {b['name']}: a tier that the patch did not change has an old value")
            had, factor = PATCH_WEIGHTS.get((b["name"], m["name"]), (None, None))
            if not (weights and factor) or m.get("w101") == factor: continue
            if any(t["weight"] != had for t in m["tiers"]): raise SystemExit(f"{m['name']} on {b['name']}: the file has other weights than {had}, the one before patch 1.0.1: take it out of PATCH_WEIGHTS if the file has caught up")
            for t in m["tiers"]: t["weight"] = round(had * factor)
            m["w101"] = factor; print(f"  patch 1.0.1: {m['name']} on {b['name']} rolls {factor} times as often: weight {round(had * factor)}, was {had}")
    return data


# ---- Bloodforged modifiers (the four Bloodvials) ----
# A Bloodvial puts a Bloodmark in place of a suffix, and the Reforging Bench turns the mark into one of the vial's Bloodforged modifiers
# for that kind of item: a Fractured suffix called "of Blood". Which modifiers there are, on which kinds of item, at which modifier
# level and with which numbers is the client's (client-facts.js, bloodvials). The client's tables hold no text of a modifier, so
# the words are typed in here, from Path of Building's data (v0.28.0, Data/ModBloodmarked.lua), which has them under the same
# ids. A range in a text has to be a range of the client's values, or this script stops.
BLOOD_TEXT = {
    "ConquerorsAmuletBlindOnWarcry1": "Warcries inflict Blind",
    "ConquerorsAmuletBloodGroundBoost1": ["Skills which can be boosted by Elemental Ground Surfaces can", "also be Boosted by Blood Ground"],
    "ConquerorsAmuletGainDarknessChaosSkills1": "Gain 1 Darkness on Hit with Chaos Skills",
    "ConquerorsAmuletImpurty1": "Grants Skill: Impurity",
    "ConquerorsAmuletOpeningStrikeLeech1": "Opening Blows Leech 30% of Physical Attack Damage as Life",
    "ConquerorsAmuletSigilOfPower1": "Grants Skill: Sigil of Power",
    "ConquerorsAmuletSpellslinger1": "Grants Skill: Spellslinger",
    "ConquerorsAmuletUnleash1": "Grants Skill: Unleash",
    "ConquerorsAmuletWarcrySkillLevels1": "+(2-3) to Level of all Warcry Skill Gems",
    "ConquerorsBeltAdditionalCharmSlot1": "+1 Charm Slot",
    "ConquerorsBeltGrantsTriggerBloodNovaOnUsingLifeFlask1": "Trigger Blood Nova when you use a Life Flask",
    "ConquerorsBeltLeftRingEffect1": "(15-20)% increased bonuses gained from left Equipped Ring",
    "ConquerorsBeltMagebloodLegacy1": "Legacy of (1-14)",
    "ConquerorsBeltPurityOfFire1": "Grants Skill: Purity of Fire",
    "ConquerorsBeltPurityOfIce1": "Grants Skill: Purity of Ice",
    "ConquerorsBeltPurityOfLightning1": "Grants Skill: Purity of Lightning",
    "ConquerorsBeltRightRingEffect1": "(15-20)% increased bonuses gained from right Equipped Ring",
    "ConquerorsBodyArmourAvoidArmourBreak1": "100% reduced Armour Break taken",
    "ConquerorsBodyArmourDexAppliesToEle1": "(10-15)% of Evasion Rating also grants Elemental Damage reduction",
    "ConquerorsBodyArmourGainLifeAsEnergyShield1": "Gain (5-10)% of maximum Life as Extra maximum Energy Shield",
    "ConquerorsBodyArmourHeartOfIce1": "Grants Skill: Heart of Ice",
    "ConquerorsBodyArmourImmuneToCorruptedBlood1": "Corrupted Blood cannot be inflicted on you",
    "ConquerorsBodyArmourManaRecoupFromEle1": "(15-20)% of Elemental Damage taken Recouped as Life",
    "ConquerorsBodyArmourWitheringPresence1": "Grants Skill: Withering Presence",
    "ConquerorsBootsDecompose1": "Grants Skill: Decompose",
    "ConquerorsBootsImmuneToChill1": "Immune to Chill",
    "ConquerorsBootsImmuneToFreeze1": "Cannot be Frozen",
    "ConquerorsBowAttacksRepeat1": "Repeatable Attacks have (15-25)% chance to Repeat an additional time",
    "ConquerorsBowNaturesArchonOnOvergrow1": "(20-30)% chance to gain Nature's Archon when your Plants Overgrow",
    "ConquerorsBowPoisonOnHit1": "Always Poison on Hit with Attacks",
    "ConquerorsCasterPhysicalSpellsInflictBleed1": "Physical Spell Hits inflict Bleeding",
    "ConquerorsCrossbowLastBoltBleeds1": "The final bolt of Crossbow Attacks inflicts Bleeding on Hit",
    "ConquerorsCrossbowMergingProjectiles1": "(15-25)% chance to double Projectiles of Merging Skills",
    "ConquerorsDaggerAmbushingCorruptedBlood1": "Ambushing Hits inflict Corrupted Blood equal to (30-50)% of Damage",
    "ConquerorsDaggerEngulfInDarknessChaosSkills1": "Trigger Engulf In Darkness on Hit with Chaos Skills",
    "ConquerorsGlovesApplyHauntedOnBlind1": "Inflict Haunted for 6 seconds on Blinding an enemy",
    "ConquerorsGlovesBlindEffect1": "(40-50)% increased Blind Effect",
    "ConquerorsGlovesCriticalCullingStrike1": "Critical Strikes have Culling Strike",
    "ConquerorsGlovesPinConsumption1": "Pinned you inflict on Rare or Unique targets can be Consumed +1 time before being removed",
    "ConquerorsGrantsSpendEnduranceChargeToTriggerCraterOnSlamLanding1": "Spend an Endurance Charge if able when you Slam to Trigger Crater",
    "ConquerorsGrantsSpendPowerChargeToTriggerMoonbeamOnHit1": "Spend a Power Charge if able when you Hit an enemy to Trigger Moonbeams",
    "ConquerorsGrantsTriggerAcceleratedGrowthOnDrench1": "Trigger Accelerated Growth when you Drench an enemy",
    "ConquerorsGrantsTriggerElementalDischargeOnConsumeIgnite1": "Trigger Elemental Discharge when you Consume Ignite",
    "ConquerorsGrantsTriggerFleshChunksOnKill1": "Trigger Flesh Chunks on kill",
    "ConquerorsGrantsTriggerIceFragmentsOnHitVsFrozenEnemy1": "Trigger Ice Fragments when you Hit a Frozen enemy",
    "ConquerorsGrantsTriggerImpalingBladeOnHeavyStun1": "Trigger Impaling Blade when you Heavy Stun an enemy",
    "ConquerorsGrantsTriggerSkitteringStoneOnSlam1": "Trigger Skittering Stone on Slam",
    "ConquerorsGrantsTriggerToxicPustuleOnPoison1": "Trigger Toxic Pustule when you Poison an enemy",
    "ConquerorsHelmetGainGloryOnWarcry1": "Skills generate (3-5) Glory when you Warcry",
    "ConquerorsHelmetReducedCurseDuration1": "Curse Skills have (-50-30)% reduced Skill Effect Duration",
    "ConquerorsHelmetVampireShrines1": "Shrine Buffs you gain become Vampiric Shrine Buffs",
    "ConquerorsMaceSlamsInflictImpales1": "Impales (1-2) time on Hit with Slam Skills",
    "ConquerorsMarakethRingBreakArmourOnStun1": "Break (10-25)% of Armour on Heavy Stunning an Enemy",
    "ConquerorsMarakethRingEnemyStormElementalResistance1": "Enemies in your Storms have -(25-15)% to all Elemental Resistances",
    "ConquerorsMarakethRingReservationEfficiency1": "(5-10)% increased Reservation Efficiency of Skills",
    "ConquerorsMarakethRingSkillSpeedInStorm1": "(10-12)% increased Skill Speed while in Storm Skills you use yourself",
    "ConquerorsMarakethRingWindSkillLevel1": "+1 to Level of all Wind Skill Gems",
    "ConquerorsMeleeStrikesSplash1": "Strikes deal Splash Damage",
    "ConquerorsQuarterstaffDazeOnHitChance1": "(10-20)% chance to Daze on Hit",
    "ConquerorsQuarterstaffFreezeConsumption1": "Freeze you inflict can be Consumed +1 times before being removed",
    "ConquerorsSceptreAlliesGainRage1": "Allies in your Presence Regenerate 3 Rage per second if you have gained Rage Recently",
    "ConquerorsSceptrePuppetMasterEffect1": "(20-30)% increased Effect of Puppet Master",
    "ConquerorsShieldFociAdditionalTotem1": "+1 to maximum number of Summoned Totems",
    "ConquerorsShieldFociCooldownRecovery1": "(20-30)% increased Cooldown Recovery Rate",
    "ConquerorsShieldFociReducedCritDamageTaken1": "Hits against you have (75-100)% reduced Critical Damage Bonus",
    "ConquerorsShieldMaxBlock1": "+(2-4)% to maximum Block chance",
    "ConquerorsSpearCorruptedBlood1": "Inflicts Corrupted Blood equal to (25-35)% of Physical Hit Damage",
    "ConquerorsSwordVampiricSandDisks1": ["Your Sand Disks are Vampiric", "Trigger Blood Pool when your Sand Disks expire"],
    "ConquerorsTalismanAllFormsLunarBlessing1": "Lunar Blessing remains active in Bear and Wyvern Forms",
    "ConquerorsTalismanAllFormsWalkingCalamity1": "Walking Calamity remains active in Werewolf and Wyvern Forms",
    "ConquerorsTrapExtractAdditionalImpale1": "(25-40)% Surpassing chance to extract an additional Impale",
}

def blood_kinds(name):
    """The kinds of item that a Bloodforged modifier's spawn weights can name (tags of the client's base items) for one of the
    planner's bases. A piece of armour has the tag of its slot and one for its defences, which is how the planner's armour
    bases are split ("Gloves (STR/INT)": gloves and str_int_armour). Every shield has shield; a focus has focus and int_armour;
    Grasping Mail is a body armour with all three defences."""
    armour = re.match(r"(Body Armour|Helmet|Gloves|Boots|Shield) \((.+)\)$", name)
    if armour: return {armour[1].lower().replace(" ", "_"), "_".join(a.lower() for a in armour[2].split("/")) + "_armour"}
    if name == "Grasping Mail": return {"body_armour", "str_dex_int_armour"}
    if name == "Focus": return {"focus", "int_armour"}
    for kind, pattern in (("sword", r"Sword$"), ("mace", r"Mace$"), ("wand", r"Wand$"), ("warstaff", r"^Warstaff$"), ("staff", r"(?<!War)[Ss]taff$")):
        if re.search(pattern, name): return {kind}
    return {name.lower()} if name in ("Ring", "Amulet", "Belt", "Dagger", "Bow", "Crossbow", "Spear", "Talisman", "Sceptre") else set()

def blood_words(mod_id, text, values):
    """A Bloodforged modifier's name (every number a #) and the text of its one tier, from the typed text and the client's values
    ("10 to 25", "-25 to -15", "1")."""
    text = text if isinstance(text, str) else ", ".join(text)      # two lines of one modifier: one text with a comma, as in the file
    ranges = {tuple(sorted(abs(int(x)) for x in v.split(" to "))) for v in values.split(", ") if " to " in v}
    def tier(m):
        a, b = sorted((float(m[2]), float(m[3])))
        if tuple(sorted((abs(int(a)), abs(int(b))))) not in ranges: raise SystemExit(f"{mod_id}: the text has {m[0]}, the client's values are {values}")
        # "-(25-15)%" is a number from -25 to -15: the sign stays in front. "(-50-30)% reduced" runs from 50% more to 30% less.
        return f"({fmt(a)}–{fmt(b)})" if m[1] == "(" and text[m.start() - 1:m.start()] == "-" else f"({m[2]}–{m[3]})" if m[2].startswith("-") else f"{fmt(a)}–{fmt(b)}"
    val = re.sub(r"(\()(-?\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)\)", tier, text)
    if len(ranges) != len(re.findall(r"\(-?\d+(?:\.\d+)?-\d+(?:\.\d+)?\)", text)): raise SystemExit(f"{mod_id}: the client has the ranges {values}, the text is {text!r}")
    return re.sub(r"\(-?[\d.]+–[\d.]+\)|[\d.]+–[\d.]+|\d+(?:\.\d+)?", "#", val), val

def add_bloodforged(data):
    """The Bloodforged modifiers of each base: what a Bloodvial that is used on the base's item class can turn into there."""
    vials = client_facts().get("bloodvials", {})
    for b in data.values():
        b["mods"] = [m for m in b["mods"] if not m.get("blood")]
        if b.get("jewel"): continue
        kinds, classes, made = blood_kinds(b["name"]), set(client_classes(b["name"])), {}
        for vial in sorted(vials):
            if not classes & set(vials[vial]["classes"]): continue
            for mod_id, fact in sorted(vials[vial]["mods"].items()):
                on, side, level, rest = re.match(r"(.+?): (\w+) (\d+) (.*)$", fact).groups()
                if not kinds & set(on.split(", ")): continue
                families, values = rest.split(": ") if ": " in rest else ("", rest.lstrip(": "))
                if mod_id not in BLOOD_TEXT: raise SystemExit(f"{mod_id} ({vial}): the client has it and BLOOD_TEXT does not; add its text")
                name, val = blood_words(mod_id, BLOOD_TEXT[mod_id], values)
                entry = made.setdefault(mod_id, {"id": "blood_" + mod_id, "name": name, "type": side, "groups": [f for f in families.split(" + ") if f], "tags": [],
                                                 "tiers": [{"t": "T1", "ilvl": int(level), "weight": 0, "val": val}], "blood": []})
                entry["blood"].append(vial)
        b["mods"].extend(made[k] for k in sorted(made))
        b["mods"].sort(key=lambda x: (x["type"] != "prefix", -x["tiers"][0]["weight"]))
    unused = sorted(set(BLOOD_TEXT) - {k for v in vials.values() for k in v["mods"]})
    if unused: raise SystemExit(f"BLOOD_TEXT has texts that the client has no modifier for: {', '.join(unused)}")
    return data

# ---- The minion modifiers of the Genesis Tree ----
# Rings and belts that come from the Genesis Tree can have minion modifiers that nothing else puts on an item: in the client's tables
# their only spawn weight is on a tag that the tree gives the item it makes (client-facts.js, treeMods: which, on rings or belts,
# at which modifier level, with which numbers and tags). They are in the list so that such an item can be read and planned from. They
# never roll: weight 0, and tree is true. The words are typed in here, from Path of Building's data (v0.28.0, Data/ModItem.lua), which
# has them under the same ids and with the same numbers; an id's last digit is its tier.
TREE_TEXT = {
    "MinionAreaOfEffect": "Minions have #% increased Area of Effect",
    "MinionAttackSpeedAndCastSpeed": "Minions have #% increased Attack and Cast Speed",
    "MinionCommandSkillDamage": "Minions deal #% increased Damage with Command Skills",
    "MinionCriticalStrikeChanceRing": "Minions have #% increased Critical Hit Chance",
    "MinionCriticalStrikeMultiplierRing": "Minions have #% increased Critical Damage Bonus",
    "MinionDamage": "Minions deal #% increased Damage",
    "MinionElementalResistance": "Minions have +#% to all Elemental Resistances",
    "MinionGemLevelBelt": "+# to Level of all Minion Skills",
    "MinionImmobilisationBuildup": "Minions have #% increased Immobilisation buildup",
    "MinionLifeRing": "Minions have #% increased maximum Life",
    "MinionMovementSpeed": "Minions have #% increased Movement Speed",
    "MinionReviveSpeed": "Minions Revive #% faster",
    "OfferingDuration": "Offering Skills have #% increased Duration",
}

def add_tree(data):
    """The minion modifiers that a ring or belt can only have from the Genesis Tree."""
    facts, unused = client_facts().get("treeMods", {}), set(TREE_TEXT)
    for b in data.values():
        b["mods"] = [m for m in b["mods"] if not m.get("tree")]
        made = {}
        for mod_id, fact in sorted(facts.items()):
            on, side, level, families, values, tags = re.fullmatch(r"(.+?): (\w+) (\d+) (.+?): (.+?) \[(.*)\]", fact).groups()
            if b["name"].lower() not in on.split(", "): continue
            key = mod_id.rstrip("0123456789")
            if key not in TREE_TEXT: raise SystemExit(f"{mod_id}: the client has it and TREE_TEXT does not; add its text")
            if TREE_TEXT[key].count("#") != 1 or "," in values: raise SystemExit(f"{mod_id}: its text has not one number for each value of the client ({values})")
            unused.discard(key)
            # (The file's own words for the tags: "minion damage", and none for resource.)
            entry = {"id": "tree_" + key, "name": TREE_TEXT[key], "type": side, "groups": families.split(" + "),
                     "tags": [x.replace("_", " ") for x in tags.split(", ") if x != "resource"], "tiers": [], "tree": True}
            if {k: v for k, v in made.setdefault(key, entry).items() if k != "tiers"} != {k: v for k, v in entry.items() if k != "tiers"}: raise SystemExit(f"{mod_id}: not the same modifier as the other tiers of {key}")
            made[key]["tiers"].append({"t": "", "ilvl": int(level), "weight": 0, "val": TREE_TEXT[key].replace("#", values.replace(" to ", "–"))})
        for m in made.values():
            m["tiers"].sort(key=lambda t: -t["ilvl"])
            for i, t in enumerate(m["tiers"]): t["t"] = f"T{i + 1}"
        b["mods"].extend(made[k] for k in sorted(made))
        b["mods"].sort(key=lambda x: (x["type"] != "prefix", -x["tiers"][0]["weight"]))
    if unused: raise SystemExit(f"TREE_TEXT has texts that the client has no modifier for: {', '.join(sorted(unused))}")
    return data

def fix_essences(data):
    """What only an essence or alloy gives, as the client's table has it: the side, the families and the values are taken from there,
    and an outcome it does not have is left out. Craft of Exile's file still has some from before patch 1.0: the modifier of Perfect
    Essence of Sorcery as a suffix (it is a prefix), that of Swift Alloy on a ring without its second family, one for Swift Alloy on a
    belt (the client has none), and other values for Perfect Essence of Sorcery, Transcendent Alloy (wands and foci), Essence of
    Horror and The Runebinder's Alloy (sceptres)."""
    essences = client_facts()["essences"]
    for b in data.values():
        if b.get("jewel"): continue                                 # (what a Liquid Emotion adds: add_emotions)
        keep = []
        for m in b["mods"]:
            if not m.get("essOnly"): keep.append(m); continue
            outcomes = {o for e in m.get("ess", []) for o in client_outcomes(essences, e["n"], b["name"])}
            found = {(side, families) for side, level, families, values in outcomes if any(t["ilvl"] == level for t in m["tiers"])}
            # (One of several outcomes, or one for each side as the Mark of the Abyssal Lord: the one that fits as it is.)
            found = {o for o in found if o == (m["type"], frozenset(m["groups"]))} or found
            if not found: print(f"  left out, not in the client's table: {m['name']} on {b['name']}"); continue
            if len(found) != 1: raise SystemExit(f"{m['name']} on {b['name']}: the client's table has more than one outcome that fits")
            (side, families), = found
            if side != m["type"]: print(f"  side from the client: {m['name']} on {b['name']}: {side}, not {m['type']}"); m["type"] = side
            if families != frozenset(m["groups"]): print(f"  families from the client: {m['name']} on {b['name']}: {sorted(families)}"); m["groups"] = sorted(families)
            # (A modifier without a number in its text has a value that is only on or off, or none that the text tells.)
            for t in m["tiers"] if "#" in m["name"] else []:
                own = {values for s, level, f, values in outcomes if (s, level, f) == (side, t["ilvl"], families)}
                if len(own) != 1 or m["name"].count("#") != len(min(own)): raise SystemExit(f"{m['name']} on {b['name']}, level {t['ilvl']}: the client's table does not have one range for each number of the text")
                values, = own
                if sorted(values_in(m["name"], t["val"])) == sorted(values): continue
                old, new = t["val"], iter(values); t["val"] = re.sub("#", lambda _: next(new), m["name"])
                print(f"  values from the client: {m['name']} on {b['name']}: {t['val']!r}, not {old!r}")
            words_from_client(b, m)
            keep.append(m)
        b["mods"] = sorted(keep, key=lambda x: (x["type"] != "prefix", -x["tiers"][0]["weight"]))
    return data


# ---- One entry for a modifier that rolls and that an essence gives as well ----
# Craft of Exile's file has a list of its own for what essences and alloys give. Where that is something the base rolls too, the modifier
# would stand twice in the planner's list, and a plan for one of the two would not know the other's way to it. It is the same modifier
# when the side, the words, the families and the numbers of the tier are the same: nothing on the item tells the two apart but that an
# essence's modifier is crafted. The one entry is then the one that rolls, with the essence noted on the tier with those numbers.
# Two things stay the essence's own: "lvl", the level of what it gives, which can be another one than that of the tier that rolls
# (Omen of Whittling goes by it), and "was", the entry it had, for crafts that were saved with it: [id, number of the tier there].
# Where the numbers differ (Prismatic Alloy: 40-50% increased Exposure Effect, on bases that roll 25-40% and 41-55%) these are two
# modifiers and stay two entries. So do a modifier that rolls and one from the Well of Souls with the same words: the game tells a
# desecrated modifier apart, on the item and in its rules.
def part_doubles(data):
    """The entries as they are in the source, from data in which they were joined, so that fix_essences sees each of them again."""
    for b in data.values():
        for m in list(b["mods"]):
            back = {}
            for e in [e for e in m.get("ess", []) if "was" in e]:
                back.setdefault(e["was"][0], []).append(e); m["ess"].remove(e)
            if back and not m["ess"]: del m["ess"]
            for old, given in back.items():
                tiers = {e["was"][1]: {"t": f"T{e['was'][1] + 1}", "ilvl": e["lvl"], "weight": 0, "val": m["tiers"][e["ti"]]["val"]} for e in given}
                b["mods"].append({"id": old, "name": m["name"], "type": m["type"], "groups": m["groups"], "tags": m["tags"], "tiers": [tiers[k] for k in sorted(tiers)],
                                  "ess": [{**{k: v for k, v in e.items() if k != "was"}, "ti": e["was"][1]} for e in given], "essOnly": True})
    return data

def join_doubles(data):
    """Note on every modifier that rolls which essence or alloy gives the very same one, and drop the entry that this essence had."""
    for b in data.values():
        if b.get("jewel"): continue                                 # (what a Liquid Emotion adds is noted like that from the start: add_emotions)
        for e in [m for m in b["mods"] if m.get("essOnly") and not any(x["alt"] for x in m["ess"])]:
            for m in b["mods"]:
                if m.get("essOnly") or m.get("des") or (m["name"], m["type"], set(m["groups"])) != (e["name"], e["type"], set(e["groups"])): continue
                at = [next((i for i, t in enumerate(m["tiers"]) if t["val"] == own["val"]), None) for own in e["tiers"]]
                if None in at: print(f"  two entries, with other numbers: {m['name']} on {b['name']}: {[t['val'] for t in e['tiers']]} is no tier of the one that rolls"); break
                m.setdefault("ess", []).extend({**x, "ti": at[x["ti"]], "was": [e["id"], x["ti"]]} for x in e["ess"])
                b["mods"].remove(e)
                print(f"  one entry: {m['name']} on {b['name']}, from {', '.join(x['n'] for x in e['ess'])}")
                break
    return data

def hold(data):
    """All that is taken from the client's facts, and what patch 1.0.1 changed. (The doubles last: they go by the values that come before.)"""
    return join_doubles(add_tree(add_bloodforged(add_essences(fix_essences(patch_1_0_1(part_doubles(add_emotions(right_way_round(data)))))))))


def bases_of(js):
    """The bases in the text of a data.js."""
    i = js.index("const BASES = ") + len("const BASES = ")
    return json.loads(js[i:js.rindex(";")])

def data_from(path):
    """The bases of a data.js that is already there."""
    return bases_of(open(path, encoding="utf-8").read())

def timeless_from(path):
    """Its Time-Lost jewels."""
    return {k: v for k, v in data_from(path).items() if v.get("timeless")}


def render(data, as_of):
    """The text of data.js."""
    return (f"/* PoE2 1.0 mod data — generated by build_data.py from Craft of Exile (craftofexile.com), its data file as downloaded on {as_of}. */\n"
            "const BASES = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="Regenerate renderer/data.js.")
    ap.add_argument("--source", help="a saved copy of Craft of Exile's PoE2 data file; nothing is downloaded")
    ap.add_argument("--as-of", help="the day that copy was downloaded (YYYY-MM-DD); default: today")
    ap.add_argument("--again", action="store_true", help="apply the client's facts to the data.js that is there; nothing is downloaded")
    args = ap.parse_args()
    if args.again:
        args.as_of = re.search(r"downloaded on (\d{4}-\d\d-\d\d)", open("renderer/data.js", encoding="utf-8").readline()).group(1)
        data = data_from("renderer/data.js")
    elif args.source:
        raw = open(args.source, encoding="utf-8").read()
        data = build(json.loads(raw[raw.index("{"):]))
        data.update(timeless_from("renderer/data.js"))
        data = {k: data[k] for k in sorted(data, key=lambda k: data[k]["name"])}
    else:
        print("Downloading Craft of Exile PoE2 dataset…")
        data = build(fetch())
        print("Downloading Time-Lost jewels from poe2db…")
        try:
            data.update(fetch_timeless())
            data = {k: data[k] for k in sorted(data, key=lambda k: data[k]["name"])}
        except Exception as e:
            print("Time-Lost fetch skipped:", e)
    hold(data)
    as_of = args.as_of or datetime.date.today().isoformat()
    open("renderer/data.js", "w", encoding="utf-8").write(render(data, as_of))
    total = sum(len(v["mods"]) for v in data.values())
    print(f"Wrote data.js — {len(data)} bases, {total} modifiers.")
