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
Craft of Exile's file has a few of these as they were before patch 1.0. To apply that
to the data.js that is already there, without a download:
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
    # several random alternatives (e.g. Essence of the Infinite = Str OR Dex OR Int). Alloys work
    # like Perfect essences ("Removes a random modifier and augments a Rare item with a new
    # guaranteed modifier") and are stored with them, so they are kind "r" too.
    REPLACE_ESS = {"Essence of Delirium", "Essence of Horror", "Essence of Hysteria",
                   "Essence of Insanity", "Essence of the Abyss", "Essence of the Breach"}
    essmap = {}; level_fix = {}
    for e in d["essences"]["seq"]:
        nm = e.get("name_essence") or ""; t = e.get("tiers")
        if not t: continue
        kind = "r" if (nm.startswith("Perfect ") or nm in REPLACE_ESS or nm.endswith(" Alloy")) else "u"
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
    """All that is taken from the client's facts."""
    return join_doubles(fix_essences(part_doubles(add_emotions(data))))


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
