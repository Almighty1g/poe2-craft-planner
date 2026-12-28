#!/usr/bin/env python3
"""Does every modifier of renderer/data.js say what the game says, and not only have the right numbers?

    python3 check_meaning.py --export <client export> --pob <texts>           # hold every text against its source, rewrite tests/meanings.json
    python3 check_meaning.py --export <client export> --pob <texts> --check   # write nothing; exit 1 if something differs

Patch 1.0.0 gave Celestial Alloy critical hit chance in place of attack speed and left the numbers. A comparison of sides, families
and values did not see it, and the planner had the old words for weeks.

For each tier of each modifier the client's own modifier is looked up: by side, families and modifier level, and by where it comes
from (an essence or alloy: the very modifier that the client's table names for it on that item; one that rolls: one with a spawn
weight; a desecrated or Bloodforged one: one of theirs). The client has numbers and stats and no words. The words for the client's id
are Path of Building's (--pob: a folder with its modifier tables as JSON: ModItem, ModItemExclusive, ModVeiled, ModJewel,
ModBloodmarked). Where they differ from ours in more than the order of the lines, the text has to stand in SAME below with the reason
why it means the same. Anything else stops the check.

What is kept (tests/meanings.json) is derived: for each modifier of the list a short fingerprint of the client's stats behind it. The
test then needs neither the client nor Path of Building to see that a modifier is new, or has other words than those that were checked.
"""
import argparse, hashlib, json, os, re, sys
import build_data as B

HERE = os.path.dirname(os.path.abspath(__file__))
DATA, OUT = os.path.join(HERE, "renderer", "data.js"), os.path.join(HERE, "tests", "meanings.json")
STATS = ["Stat" + str(n) for n in range(1, 7)]
# Texts that are not the source's, word for word, and mean the same: the start of our text -> why.
SAME = {
    "#% increased Global Defences": "Armour, Evasion and Energy Shield are the global defences; another wording of the same stat.",
    "#% increased Spirit Reservation Efficiency of Skills": "The source leaves out \"of Skills\".",
    "#% increased effect of Socketed Items": "The source says \"Socketed Augment Items\"; one stat for all that is socketed.",
    "Critical Hits with this weapon inflicts Corrupted Blood": "The same words; the source breaks the line in the middle.",
    "Empowered Spells inflict Corrupted Blood": "The same words; the source breaks the line in the middle.",
    "+# to maximum number of Summoned Ballista Totems": "The stat is the number of ballista totems allowed; the source says \"Ballista Totem Limit\".",
    "#% chance to Chain an additional time": "The stat is the chance of an attack's projectiles to chain; the source names the projectiles.",
    "#% of Physical damage taken as Lightning damage while Blocking": "The same; the source's text for the second number has a hole.",
    "Warcries Empower # additional Attacks": "The client has 1 to 2; the source writes out the 1.",
    "Increases and Reductions to ": "Three modifiers with one wording and the elements in turn, one for each jewel; the source's lines break in the middle.",
    "Allocates a random Notable Passive Skill": "The source has no text for it; the client's stat is a granted notable passive.",
    "#% Surpassing Chance to gain a Puppet Master stack": "The source has no text for it; the client's stat says the same.",
}


def words(text):
    text = re.sub(r"(small|notable) passive skills in radius also grant ", "", text.lower())
    text = re.sub(r"\[([^|\]]*)\|([^\]]*)\]", r"\2", text).replace("upgrades radius to large25%", "upgrades radius to large\n25%")
    parts = []
    for p in re.split(r"\n|, ", re.sub(r"\ban additional\b", "1 additional", text).replace(", and", " and")):
        p = re.sub(r"\(([-+\d.]+)[-–]([-+\d.]+)\)|[-+]?\d+(\.\d+)?([-–]\d+(\.\d+)?)?", "#", p)
        parts.append(re.sub(r"(# ?)+", "# ", re.sub(r"[+%()\s,/]+", " ", p)).strip())
    return sorted(parts)


def main():
    ap = argparse.ArgumentParser(description="Hold the words of every modifier against the client's stats and Path of Building's texts.")
    ap.add_argument("--export", default=os.environ.get("POE2_CLIENT_EXPORT")); ap.add_argument("--pob", default=os.environ.get("POE2_POB_TEXTS")); ap.add_argument("--check", action="store_true")
    a = ap.parse_args()
    if not a.export or not a.pob: sys.exit("Pass --export and --pob (or set POE2_CLIENT_EXPORT and POE2_POB_TEXTS)")
    load = lambda n: json.load(open(os.path.join(a.export, n + ".json"), encoding="utf-8"))
    mods, family, stats = load("Mods"), load("ModFamily"), load("Stats"); text = {}
    for n in ("ModItem", "ModItemExclusive", "ModVeiled", "ModJewel", "ModBloodmarked"):
        for k, v in json.load(open(os.path.join(a.pob, n + ".json"), encoding="utf-8")).items():
            text.setdefault(k, "\n".join(v[x] for x in sorted((x for x in v if x.isdigit()), key=int)))
    families = lambda m: frozenset(family[f]["Id"] for f in m["Families"])
    essences, targets, items, classes = load("Essences"), load("EssenceTargetItemCategories"), load("BaseItemTypes"), load("ItemClasses"); given = {}
    for r in load("EssenceMods"):
        on = {classes[c]["Name"] for c in targets[r["TargetItemCategory"]]["ItemClasses"]} if r["TargetItemCategory"] is not None else set()
        for x in ([] if r["Mod"] is None else [r["Mod"]]) + list(r["OutcomeMods"] or []): given.setdefault(items[essences[r["Essence"]]["BaseItemType"]]["Name"], []).append((on, mods[x]))
    by = {}
    for m in mods: by.setdefault((m["GenerationType"], families(m), m["Level"]), []).append(m)
    print_of = lambda m: ",".join(stats[m[s]]["Id"] for s in STATS if m[s] is not None)
    kept, wrong, tiers = {}, {}, 0
    for b in B.data_from(DATA).values():
        for m in b["mods"]:
            side, fam = {"prefix": 1, "suffix": 2}[m["type"]], frozenset(m["groups"])
            source = "desecrated" if m.get("des") else "vial" if m.get("blood") else "tree" if m.get("tree") else "essence" if m.get("essOnly") else "rolls"
            seen = set()
            for n, t in enumerate(m["tiers"]):
                tiers += 1
                levels = {t["ilvl"]} | {e["lvl"] for e in m.get("ess", []) if e.get("ti") == n}
                can = [x for l in levels for x in by.get((side, fam, l), [])]
                if source == "essence" and not b.get("jewel"):
                    can = [x for e in m["ess"] if e["ti"] == n for on, x in given.get(e["n"], []) if on & set(B.client_classes(b["name"])) and x["GenerationType"] == side and families(x) == fam]
                elif source == "desecrated": can = [x for x in can if x["Domain"] not in (1, 11, 30) and any(x["SpawnWeight_Values"])] or can
                elif source == "rolls": can = [x for x in can if any(x["SpawnWeight_Values"])] or can
                fit = [x for x in can if x["Id"] in text and words(text[x["Id"]]) == words(t["val"])]
                if not fit and any(m["name"].startswith(k) for k in SAME): fit = can
                if not fit: wrong.setdefault((m["name"], source), f"{b['name']}, {t['t']}: {t['val']!r}; the source has " + (" or ".join(sorted({repr(text.get(x['Id'], '(no text) ' + print_of(x))) for x in can})[:3]) or "no such modifier"))
                seen |= {print_of(x) for x in fit}
            key = "|".join([source, m["type"], "+".join(sorted(m["groups"])), m["name"]])
            kept.setdefault(key, set()).update(seen)
    for (name, source), why in wrong.items(): print(f"DIFFERS ({source}) {name}: {why}")
    if wrong: sys.exit(f"{len(wrong)} modifiers do not say what the source says")
    out = json.dumps({"about": "Made by check_meaning.py. source|side|families|words of a modifier: a fingerprint of the client's stats behind it.",
                      "mods": {k: hashlib.sha256(";".join(sorted(v)).encode()).hexdigest()[:8] for k, v in sorted(kept.items())}}, indent=0, ensure_ascii=False) + "\n"
    if a.check:
        if open(OUT, encoding="utf-8").read() != out: sys.exit("tests/meanings.json is out of date: run without --check")
    else: open(OUT, "w", encoding="utf-8").write(out)
    print(f"{tiers} tiers, {len(kept)} modifiers: all of them say what the source says")


if __name__ == "__main__":
    main()
