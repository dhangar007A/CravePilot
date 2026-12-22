"""Verify the supplied v1 archive and stage its JSON files for seeding and evals."""

import argparse
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
from zipfile import BadZipFile, ZipFile


ROOT = Path(__file__).resolve().parents[1]
DEFAULT = ROOT / "1797832421911-twiggy_genie_v1.zip"
OUT = ROOT / "data" / "twiggy_genie_v1"
DIGEST = "c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f"
FILES = ("restaurants.json", "dishes.json", "intents.json")


def check(condition, message):
    if not condition:
        raise ValueError(message)


def validate(restaurants, dishes, intents):
    for rows, expected, name in (
        (restaurants, {f"R{n:03}" for n in range(1, 121)}, "restaurants"),
        (dishes, {f"D{n:04}" for n in range(1, 3001)}, "dishes"),
        (intents, set(range(1, 41)), "intents"),
    ):
        check(len(rows) == len(expected) and {r["id"] for r in rows} == expected,
              f"Missing, unexpected or duplicate IDs in {name}")
    cities = Counter(r["city"] for r in restaurants)
    check(len(cities) == 6 and set(cities.values()) == {20}, "Unexpected cities")
    check(Counter(d["restaurant_id"] for d in dishes) == {r["id"]: 25 for r in restaurants},
          "Each restaurant must have 25 dishes")
    check(all(0 <= d["spice_level"] <= 5 for d in dishes), "Invalid spice level")
    check(all(i["profile"]["city"] in cities and i["text"] and i["expect"] for i in intents),
          "Invalid eval case")
    print(f"{len(restaurants)} restaurants in {len(cities)} cities, "
          f"{sum(not r['is_open'] for r in restaurants)} closed")
    print(f"{len(dishes)} dishes, {sum(d['spice_level'] == 0 for d in dishes)} at spice level 0")
    print(f"{len(intents)} intents, {len({i['text'] for i in intents})} distinct requests")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path, nargs="?", default=DEFAULT)
    parser.add_argument("--check", action="store_true", help="Verify staged files without writing")
    args = parser.parse_args()
    try:
        check(sha256(args.archive.read_bytes()).hexdigest() == DIGEST,
              "Archive differs from the supplied v1 ZIP. Review it before updating the digest.")
        with ZipFile(args.archive) as archive:
            files = {name: archive.read(f"twiggy_genie_v1/{name}") for name in FILES}
        validate(*(json.loads(files[name]) for name in FILES))
        for name, raw in files.items():
            path = OUT / name
            if args.check or path.exists():
                check(path.is_file() and path.read_bytes() == raw,
                      f"Missing or changed file: {path}. Preserve edits before re-staging.")
        if not args.check:
            OUT.mkdir(parents=True, exist_ok=True)
            for name, raw in files.items():
                if not (OUT / name).exists():
                    (OUT / name).write_bytes(raw)
        print("Verified" if args.check else "Prepared", OUT)
    except (OSError, BadZipFile, ValueError, KeyError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
