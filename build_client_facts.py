#!/usr/bin/env python3
"""
Regenerate renderer/client-facts.js: the few facts the planner takes straight from the game client.

The client's data tables are not kept in this repository. Export them yourself with the public
`pathofexile-dat` tool (https://github.com/SnosMe/poe-dat-viewer, folder `lib`) for the patch you
want. The export's config.json needs these tables:

    CurrencyExchange       columns Item, EnabledInStandardLeague, EnabledInChallengeLeague
    BaseItemTypes          columns Name, ItemClass, Implicit_Mods
    ItemClasses            column  Name
    Stats                  column  Id
    TieredCurrency         columns BaseItemType, MinimumModLevel
    AbyssBenchTicketTypes  columns BaseItemType, UsableOnItemClasses, MaximumItemLevel, MinimumModLevel
    LiquidEmotionOutcomes  columns BaseItemType, RadiusJewel, and Prefix / Suffix for Ruby, Emerald, Sapphire, Diamond
    Mods                   columns Id, Level, GenerationType, Families, Stat1 to Stat6, Stat1Value to Stat6Value,
                           Domain, ImplicitTags, SpawnWeight_Tags, SpawnWeight_Values
    Tags                   column  Id
    ConquerorsCurrencyTypes  columns ItemClasses and Name, and three that the community's schema has no names for: the first (the
                           currency), the fourth (the minimum modifier level) and the sixth (the tag of the modifiers that its
                           mark becomes). pathofexile-dat leaves columns without a name out, so this one table has to be
                           exported with every column of the schema; the three are then expected as _c0, _c3 and _c5. Its file can
                           be in the export folder or in a folder "allcols" in it.
    ModFamily              column  Id
    Essences               column  BaseItemType
    EssenceMods            columns Essence, TargetItemCategory, Mod, OutcomeMods, OutcomeModWeights
    EssenceTargetItemCategories  column ItemClasses

Then run:

    python3 build_client_facts.py --export /path/to/export            # rewrite renderer/client-facts.js
    python3 build_client_facts.py --export /path/to/export --check    # exit 1 if that file is out of date

The export folder holds one <Table>.json per table, either directly or under tables/English/.
The patch number is read from the export's config.json (or pass --patch). The environment variable
POE2_CLIENT_EXPORT can stand in for --export.

What is derived, and from where:
    standardOnly   CurrencyExchange rows enabled in Standard leagues but not in challenge leagues
    challengeOnly  the opposite (none in 1.0)
    minModLevel    TieredCurrency.MinimumModLevel for each Greater / Perfect currency
    bones          AbyssBenchTicketTypes: item classes, maximum item level, minimum modifier level
    emotions       LiquidEmotionOutcomes: for each Liquid Emotion the kind of jewel it is for ("on"), and for each jewel
                   the side and the modifier families of what it adds (all of them are of modifier level 1)
    weightedEssences  EssenceMods: the essences that add one of several modifiers and for which the client has a weight
                   for each: the side and the modifier families of every outcome, with its weight
    essences       EssenceMods: for each essence and alloy, by the item classes it is used on, what it adds: the side, the
                   modifier level, the modifier families and the range of each of its values (without a sign; 1 or 0 for one that is
                   only on or off); where it adds one of several, each of them
    baseTypes      BaseItemTypes.Implicit_Mods: the bases whose own modifier changes what the item can hold, by the name of the
                   base: its item class, and "prefix" and "suffix" (the item's line "+2 Prefix Modifiers allowed" is prefix: 2,
                   "-2 Suffix Modifiers allowed" is suffix: -2) or "quality" ("+20% to Maximum Quality" is quality: 20)
    bloodvials     ConquerorsCurrencyTypes and Mods: for each Bloodvial the item classes it is used on, the name its mark has on
                   an item ("Bloodmarked by Rithva"), the minimum modifier level of what the mark becomes, and those
                   Bloodforged modifiers by their id: the kinds of item each can
                   be on (the tags of its spawn weights that are above zero, in their order), then the side, the modifier
                   level, the modifier families and the range of each value, with its sign
    treeMods       Mods and PassiveSkills: the minion modifiers that only the Genesis Tree puts on an item (their one spawn weight
                   above zero is on the tag genesis_tree_minion), by their id: the kinds of item, then the side, the modifier level,
                   the modifier families, the range of each value and, in brackets, the modifier's tags. The kinds are those with a
                   passive on their part of the tree that allows minion modifiers (rings and belts; the amulets' part has none), less
                   those that the modifier's own spawn weights rule out
    essenceStats   EssenceMods and Mods: the stats of what an essence or alloy adds, for those that side, level, families and values do not
                   tell apart from another modifier with other stats. (Patch 1.0.0 gave Celestial Alloy another stat and left the numbers.)
    lowers         Mods: the values of a modifier whose text the source data has the wrong way round ("increased" for a negative number)
    fluxes         Blazing, Chilling, Crackling and Void Flux: what each turns a resistance modifier into (CurrencyItems.Action)
    conversions    Expedition2ElementalModConversions, the resistance rows of ordinary items: which modifier takes another's place in
                   the other elements. lines: the families, and for each tier of an elemental one (T1 first) the tier of the chaos one.
                   Among the elements the tier stays the same (checked here). hybrid: the desecrated ones with two resistances
    skillBases     ItemInherentSkills: the kinds of item whose bases grant a skill ("all": every base that is not made for a unique item), or the
                   names of the bases that do
    itemCurrency   every item of the currency exchange that is used on something else (CurrencyItems.CurrencyUseType is not "in hand
                   only", with an action), and every omen: the list that tests/currency-list.test.cjs goes through
"""
import argparse, json, os, re, sys

TABLES = ["CurrencyExchange", "BaseItemTypes", "ItemClasses", "TieredCurrency", "AbyssBenchTicketTypes", "LiquidEmotionOutcomes", "Mods", "ModFamily", "Essences", "EssenceMods", "EssenceTargetItemCategories", "Stats", "Tags", "ConquerorsCurrencyTypes", "PassiveSkills", "CurrencyItems", "Expedition2ElementalModConversions", "ItemInherentSkills"]
# The stats of a base's own modifier that change what the item can hold: how many prefixes and suffixes, and how much quality.
HOLDS = {"local_maximum_prefixes_allowed_+": "prefix", "local_maximum_suffixes_allowed_+": "suffix", "local_maximum_quality_+": "quality"}
# The Genesis Tree: the tag that its minion modifiers have their spawn weight on, and the stat of the passive that allows them.
TREE_TAG, TREE_STAT = "genesis_tree_minion", "brequel_reward_enable_minion_modifiers"
# The elements of a resistance, as the conversion table's columns name them, and the rows' names.
ELEMENTS = {"fire": "FireMod", "cold": "ColdMod", "lightning": "LightningMod", "chaos": "ChaosMod"}
CONVERSIONS = {"resistance": r"Resist\d+", "maximum": r"MaximumResistance\d+"}
FLUX_ACTION = "convert_elemental_resists_to_"
JEWELS = ["Ruby", "Emerald", "Sapphire", "Diamond"]
SIDES = {1: "prefix", 2: "suffix"}      # Mods.GenerationType
STATS = ["Stat" + str(n) for n in range(1, 7)]
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "renderer", "client-facts.js")


# The columns of a table that the community's schema has no names for, as they are called when the table is exported with every
# column: the table is then taken from the first place that has them (the export folder, tables/English, allcols).
UNNAMED = {"ConquerorsCurrencyTypes": ("_c0", "_c3", "_c5")}


def load(export, name):
    found = None
    for sub in ("", os.path.join("tables", "English"), "allcols"):
        p = os.path.join(export, sub, name + ".json")
        if os.path.exists(p):
            with open(p, encoding="utf-8") as f:
                rows = json.load(f)
            if not rows or all(c in rows[0] for c in UNNAMED.get(name, ())):
                return rows
            found = found or rows
    if found is not None:
        sys.exit(f"{name}.json has no columns {', '.join(UNNAMED[name])}: export the table with every column of the schema (see the top of this file)")
    sys.exit(f"{name}.json not found in {export} (looked there, in tables/English/ and in allcols/)")


def patch_of(export, given):
    if given:
        return given
    for name in ("config.json", "export-config.json"):
        p = os.path.join(export, name)
        if os.path.exists(p):
            with open(p, encoding="utf-8") as f:
                patch = json.load(f).get("patch")
            if patch:
                return str(patch)
    sys.exit("No patch number: pass --patch or keep the export's config.json next to the tables")


def need(rows, table, *cols):
    missing = [c for c in cols if rows and c not in rows[0]]
    if not rows or missing:
        sys.exit(f"{table}: {'no rows' if not rows else 'missing column ' + ', '.join(missing)}; check the export's config.json")


def derive(export, patch):
    t = {name: load(export, name) for name in TABLES}
    need(t["BaseItemTypes"], "BaseItemTypes", "Name", "ItemClass", "Implicit_Mods")
    need(t["Stats"], "Stats", "Id")
    need(t["ItemClasses"], "ItemClasses", "Name")
    need(t["CurrencyExchange"], "CurrencyExchange", "Item", "EnabledInStandardLeague", "EnabledInChallengeLeague")
    need(t["TieredCurrency"], "TieredCurrency", "BaseItemType", "MinimumModLevel")
    need(t["AbyssBenchTicketTypes"], "AbyssBenchTicketTypes", "BaseItemType", "UsableOnItemClasses", "MaximumItemLevel", "MinimumModLevel")
    need(t["LiquidEmotionOutcomes"], "LiquidEmotionOutcomes", "BaseItemType", "RadiusJewel", *[j + s for j in JEWELS for s in ("Prefix", "Suffix")])
    need(t["Mods"], "Mods", "Id", "Level", "GenerationType", "Families", *STATS, *[s + "Value" for s in STATS], "Domain", "ImplicitTags", "SpawnWeight_Tags", "SpawnWeight_Values")
    need(t["Tags"], "Tags", "Id")
    need(t["PassiveSkills"], "PassiveSkills", "Stats", "BrequelTree")
    need(t["ConquerorsCurrencyTypes"], "ConquerorsCurrencyTypes", "ItemClasses", "Name", *UNNAMED["ConquerorsCurrencyTypes"])
    need(t["ModFamily"], "ModFamily", "Id")
    need(t["Essences"], "Essences", "BaseItemType")
    need(t["EssenceMods"], "EssenceMods", "Essence", "TargetItemCategory", "Mod", "OutcomeMods", "OutcomeModWeights")
    need(t["EssenceTargetItemCategories"], "EssenceTargetItemCategories", "ItemClasses")
    need(t["ItemInherentSkills"], "ItemInherentSkills", "BaseItemType", "SkillsGranted")
    need(t["CurrencyItems"], "CurrencyItems", "BaseItemType", "CurrencyUseType", "Action")
    need(t["Expedition2ElementalModConversions"], "Expedition2ElementalModConversions", "Id", *ELEMENTS.values())
    item = lambda i: t["BaseItemTypes"][i]["Name"]
    cls = lambda i: t["ItemClasses"][i]["Name"]

    standard, challenge = [], []
    for r in t["CurrencyExchange"]:
        s, c = bool(r["EnabledInStandardLeague"]), bool(r["EnabledInChallengeLeague"])
        if s and not c:
            standard.append(item(r["Item"]))
        if c and not s:
            challenge.append(item(r["Item"]))
    if len(set(standard)) != len(standard):
        sys.exit("CurrencyExchange lists a Standard-only item twice")

    min_mod = {item(r["BaseItemType"]): int(r["MinimumModLevel"]) for r in t["TieredCurrency"]}

    bones = {}
    for r in t["AbyssBenchTicketTypes"]:
        bones[item(r["BaseItemType"])] = {
            "classes": [cls(i) for i in r["UsableOnItemClasses"]],
            "maxItemLevel": int(r["MaximumItemLevel"]) or None,      # the client stores 0 for "no maximum"
            "minModLevel": int(r["MinimumModLevel"]),
        }

    emotions = {}
    for r in t["LiquidEmotionOutcomes"]:
        outcomes = {}
        for jewel in JEWELS:
            for column in ("Prefix", "Suffix"):
                if r[jewel + column] is None:
                    continue
                mod = t["Mods"][r[jewel + column]]
                if SIDES.get(mod["GenerationType"]) != column.lower() or int(mod["Level"]) != 1:
                    sys.exit(f"LiquidEmotionOutcomes: {item(r['BaseItemType'])} adds {mod['Id']}, which is not a {column.lower()} of modifier level 1")
                outcomes.setdefault(jewel, {})[column.lower()] = " + ".join(t["ModFamily"][f]["Id"] for f in mod["Families"])
        emotions[item(r["BaseItemType"])] = {"on": "Time-Lost" if r["RadiusJewel"] else "basic", **outcomes}

    weighted = {}
    for r in t["EssenceMods"]:
        if not r["OutcomeModWeights"]:
            continue
        name = item(t["Essences"][r["Essence"]]["BaseItemType"])
        if len(r["OutcomeModWeights"]) != len(r["OutcomeMods"]) or name in weighted:
            sys.exit(f"EssenceMods: the outcomes of {name} are not one list with a weight for each")
        weighted[name] = [{
            "side": SIDES[t["Mods"][m]["GenerationType"]],
            "families": " + ".join(t["ModFamily"][f]["Id"] for f in t["Mods"][m]["Families"]),
            "weight": int(w),
        } for m, w in zip(r["OutcomeMods"], r["OutcomeModWeights"])]

    def outcome(i):
        m = t["Mods"][i]
        ranges = [sorted(abs(int(v)) for v in m[s + "Value"]) for s in STATS if m[s] is not None]
        values = ", ".join(str(v[0]) if v[0] == v[-1] else f"{v[0]}–{v[-1]}" for v in ranges)
        return f'{SIDES[m["GenerationType"]]} {int(m["Level"])} {" + ".join(t["ModFamily"][f]["Id"] for f in m["Families"])}: {values}'

    essences = {}
    for r in t["EssenceMods"]:
        on = ", ".join(cls(i) for i in t["EssenceTargetItemCategories"][r["TargetItemCategory"]]["ItemClasses"])
        adds = [outcome(i) for i in ([r["Mod"]] if r["Mod"] is not None else r["OutcomeMods"])]
        if not adds:
            continue
        row = essences.setdefault(item(t["Essences"][r["Essence"]]["BaseItemType"]), {})
        if on in row:
            sys.exit(f"EssenceMods: two rows for one essence and one kind of item ({on})")
        row[on] = adds if len(adds) > 1 else adds[0]

    base_types = {}
    for b in t["BaseItemTypes"]:
        holds = {}
        for i in b["Implicit_Mods"] or []:
            m = t["Mods"][i]
            for s in STATS:
                what = HOLDS.get(t["Stats"][m[s]]["Id"]) if m[s] is not None else None
                if not what:
                    continue
                low, high = (int(v) for v in m[s + "Value"])
                if low != high or what in holds:
                    sys.exit(f"BaseItemTypes: {b['Name']} does not have one fixed number for its {what}")
                if low:
                    holds[what] = low
        if holds:
            if b["Name"] in base_types:
                sys.exit(f"BaseItemTypes: two bases are called {b['Name']}")
            base_types[b["Name"]] = {"class": cls(b["ItemClass"]), **holds}

    # The Bloodvials. A row of ConquerorsCurrencyTypes is a currency that puts a mark on an item; one with a tag is a Bloodvial, and
    # the modifiers that carry that tag are what its mark becomes. (A row whose tag no modifier carries is left out: this client has
    # one, a jewel's "Bloodstone of Sevira".)
    tag = lambda i: t["Tags"][i]["Id"]
    vials = {}
    for r in t["ConquerorsCurrencyTypes"]:
        if r["_c5"] is None:
            continue
        mods = {}
        for m in t["Mods"]:
            if r["_c5"] not in (m["ImplicitTags"] or []):
                continue
            on = [tag(k) for k, w in zip(m["SpawnWeight_Tags"], m["SpawnWeight_Values"]) if w > 0]
            if not on:
                continue
            if SIDES.get(m["GenerationType"]) != "suffix" or int(m["Level"]) < int(r["_c3"]):
                sys.exit(f"Mods: {m['Id']} is not a suffix of the vial's minimum modifier level")
            ranges = [[int(v) for v in m[s + "Value"]] for s in STATS if m[s] is not None]
            values = ", ".join(str(v[0]) if v[0] == v[-1] else f"{v[0]} to {v[-1]}" for v in ranges)
            mods[m["Id"]] = f'{", ".join(on)}: suffix {int(m["Level"])} {" + ".join(t["ModFamily"][f]["Id"] for f in m["Families"])}: {values}'
        if mods:
            name = item(r["_c0"])
            if name in vials:
                sys.exit(f"ConquerorsCurrencyTypes: two rows for {name}")
            # (The table names one class twice for the weapons' vial; each is given once here, in the table's order.)
            # (The mark's name is written with the game's link markup, "[Bloodmark|Bloodmarked] by Rithva": the words that show are kept.)
            mark = re.sub(r"\[(?:[^\]|]*\|)?([^\]]*)\]", r"\1", r["Name"] or "").strip()
            if not mark:
                sys.exit(f"ConquerorsCurrencyTypes: the mark of {name} has no name")
            vials[name] = {"classes": list(dict.fromkeys(cls(i) for i in r["ItemClasses"])), "mark": mark, "minModLevel": int(r["_c3"]), "mods": {k: mods[k] for k in sorted(mods)}}

    # The Genesis Tree. It has a part for each kind of item (BrequelTree), and the stats of a part name its kind: "brequel_reward_
    # breach_ring_chance_%". Minion modifiers can come where a passive of that part allows them.
    parts = {}
    for p in t["PassiveSkills"]:
        if p["BrequelTree"] is not None:
            parts.setdefault(p["BrequelTree"], set()).update(t["Stats"][k]["Id"] for k in p["Stats"] or [])
    kinds = []
    for stats in parts.values():
        if TREE_STAT not in stats:
            continue
        own = {m[1] for m in (re.fullmatch(r"brequel_reward_\w+_(ring|amulet|belt)_chance_\+?%", k) for k in stats) if m}
        if len(own) != 1:
            sys.exit(f"PassiveSkills: a part of the Genesis Tree with minion modifiers names {len(own)} kinds of item")
        kinds += own
    tree_mods = {}
    for m in t["Mods"]:
        weights = [(tag(k), w) for k, w in zip(m["SpawnWeight_Tags"], m["SpawnWeight_Values"])]
        if not any(k == TREE_TAG and w > 0 for k, w in weights):
            continue
        if any(w > 0 for k, w in weights if k != TREE_TAG):
            sys.exit(f"Mods: {m['Id']} has a spawn weight on another tag than the Genesis Tree's")
        # (The first of its tags that the item has decides: "ring" with 0 before the tree's tag rules rings out.)
        on = [k for k in sorted(kinds) if next(w for x, w in weights if x in (k, TREE_TAG)) > 0]
        if not on or m["GenerationType"] not in SIDES:
            sys.exit(f"Mods: {m['Id']} is no prefix or suffix of an item that the Genesis Tree makes")
        values = ", ".join(str(int(v[0])) if v[0] == v[-1] else f"{int(v[0])} to {int(v[-1])}" for v in (m[s + "Value"] for s in STATS if m[s] is not None))
        tree_mods[m["Id"]] = f'{", ".join(on)}: {SIDES[m["GenerationType"]]} {int(m["Level"])} {" + ".join(t["ModFamily"][f]["Id"] for f in m["Families"])}: {values} [{", ".join(tag(k) for k in m["ImplicitTags"])}]'

    # What an essence adds where numbers alone do not say what it is.
    stats_of = lambda m: tuple(m[s] for s in STATS if m[s] is not None)
    looks = lambda m: (m["GenerationType"], m["Level"], tuple(sorted(m["Families"])), tuple(tuple(m[s + "Value"]) for s in STATS if m[s] is not None))
    alike = {}
    for m in t["Mods"]:
        alike.setdefault(looks(m), set()).add(stats_of(m))
    essence_stats = {}
    for r in t["EssenceMods"]:
        if r["Mod"] is None or r["TargetItemCategory"] is None:
            continue
        m = t["Mods"][r["Mod"]]
        if len(alike[looks(m)]) > 1:
            on = ", ".join(cls(i) for i in t["EssenceTargetItemCategories"][r["TargetItemCategory"]]["ItemClasses"])
            essence_stats.setdefault(item(t["Essences"][r["Essence"]]["BaseItemType"]), {})[on] = ", ".join(t["Stats"][x]["Id"] for x in stats_of(m))
    lowers = {}
    for m in t["Mods"]:
        if [t["ModFamily"][f]["Id"] for f in m["Families"]] == ["ReadyStanceMovementPenalty"] and any(m["SpawnWeight_Values"]) and all(v < 0 for v in m["Stat1Value"]):
            lowers["ReadyStanceMovementPenalty"] = f'{m["Stat1Value"][0]} to {m["Stat1Value"][-1]}'

    # The Fluxes, and what the conversion table says of resistances.
    fluxes = {}
    for c in t["CurrencyItems"]:
        if c["Action"].startswith(FLUX_ACTION):
            to = c["Action"][len(FLUX_ACTION):]
            if to not in ELEMENTS:
                sys.exit(f"CurrencyItems: {item(c['BaseItemType'])} turns resistances into {to}, which is no element")
            fluxes[item(c["BaseItemType"])] = to
    family = lambda m: " + ".join(t["ModFamily"][f]["Id"] for f in m["Families"])
    lines = []
    for name, pattern in CONVERSIONS.items():
        rows = [{e: t["Mods"][r[c]] for e, c in ELEMENTS.items()} for r in t["Expedition2ElementalModConversions"] if re.fullmatch(pattern, r["Id"])]
        rows.sort(key=lambda r: r["fire"]["Level"], reverse=True)
        # (A tier is a modifier of the family among those that roll on ordinary items, the highest level first.)
        tiers = {}
        for e in ELEMENTS:
            of = {family(r[e]) for r in rows}
            if len(of) != 1:
                sys.exit(f"Expedition2ElementalModConversions: {name}, {e} has {len(of)} families")
            tiers[e] = sorted({(r[e]["Level"], r[e]["Id"]) for r in rows}, reverse=True)
        at = lambda e, r: tiers[e].index((r[e]["Level"], r[e]["Id"])) + 1
        for n, r in enumerate(rows, 1):
            if any(at(e, r) != n for e in ELEMENTS if e != "chaos"):
                sys.exit(f"Expedition2ElementalModConversions: {name}, tier {n} is not the same tier in every element")
        lines.append({"name": name, "families": {e: family(rows[0][e]) for e in ELEMENTS}, "chaosTier": [at("chaos", r) for r in rows]})
    both = [r for r in t["Expedition2ElementalModConversions"] if r["Id"] == "DesecratedHybridChaosResistance1"]
    if len(both) != 1:
        sys.exit("Expedition2ElementalModConversions: no row for the desecrated modifiers with two resistances")
    hybrid = {e: family(t["Mods"][both[0][c]]) for e, c in ELEMENTS.items()}
    # The bases that grant a skill. (A base that is made for a unique item says so in its id.)
    skilled, skill_bases = {r["BaseItemType"] for r in t["ItemInherentSkills"]}, {}
    for k in sorted({t["BaseItemTypes"][b]["ItemClass"] for b in skilled}):
        own = [n for n, b in enumerate(t["BaseItemTypes"]) if b["ItemClass"] == k and not re.search(r"Unique\d*", b["Id"])]
        with_skill = sorted({item(b) for b in own if b in skilled})
        if with_skill:
            skill_bases[cls(k)] = "all" if all(b in skilled for b in own) else with_skill
    # What can be used on an item (an omen acts through the currency that comes after it).
    use = {c["BaseItemType"]: c for c in t["CurrencyItems"]}
    on_sale = {x["Item"] for x in t["CurrencyExchange"] if x["EnabledInStandardLeague"] or x["EnabledInChallengeLeague"]}
    currency = sorted({item(b) for b in on_sale if b in use and use[b]["Action"] and use[b]["CurrencyUseType"] != 3})

    return {
        "patch": patch,
        "tables": TABLES,
        "standardOnly": standard,
        "challengeOnly": challenge,
        "minModLevel": min_mod,
        "bones": bones,
        "emotions": emotions,
        "weightedEssences": weighted,
        "essences": {k: essences[k] for k in sorted(essences)},
        "baseTypes": {k: base_types[k] for k in sorted(base_types)},
        "bloodvials": {k: vials[k] for k in sorted(vials)},
        "treeMods": {k: tree_mods[k] for k in sorted(tree_mods)},
        "essenceStats": {k: essence_stats[k] for k in sorted(essence_stats)},
        "lowers": lowers,
        "fluxes": {k: fluxes[k] for k in sorted(fluxes)},
        "conversions": {"lines": lines, "hybrid": hybrid},
        "skillBases": {k: skill_bases[k] for k in sorted(skill_bases)},
        "itemCurrency": currency,
    }


def render(facts):
    head = (
        "/* PoE2 client facts for the craft planner.\n"
        "   GENERATED by build_client_facts.py from the game client's data tables. Do not edit by hand.\n"
        f"   Patch {facts['patch']}. Tables read: {', '.join(facts['tables'])} (exported with pathofexile-dat).\n"
        "   Only the derived facts below are kept here; the tables themselves are not in this repository. */\n"
    )
    return head + "const CLIENT_FACTS = " + json.dumps(facts, indent=1, ensure_ascii=False) + ";\n"


def main():
    ap = argparse.ArgumentParser(description="Regenerate renderer/client-facts.js from a client data export.")
    ap.add_argument("--export", default=os.environ.get("POE2_CLIENT_EXPORT"), help="folder with the exported tables")
    ap.add_argument("--patch", help="patch number, if the export has no config.json")
    ap.add_argument("--check", action="store_true", help="do not write; exit 1 if the committed file differs")
    ap.add_argument("--out", default=OUT, help="output file (default: renderer/client-facts.js)")
    a = ap.parse_args()
    if not a.export:
        sys.exit("Pass --export <folder> or set POE2_CLIENT_EXPORT")
    text = render(derive(a.export, patch_of(a.export, a.patch)))
    if a.check:
        try:
            with open(a.out, encoding="utf-8") as f:
                current = f.read()
        except FileNotFoundError:
            current = None
        if current != text:
            sys.exit(f"{os.path.relpath(a.out)} is out of date for this export; run without --check")
        print(f"{os.path.relpath(a.out)} matches this export")
        return
    with open(a.out, "w", encoding="utf-8") as f:
        f.write(text)
    print(f"wrote {os.path.relpath(a.out)}")


if __name__ == "__main__":
    main()
