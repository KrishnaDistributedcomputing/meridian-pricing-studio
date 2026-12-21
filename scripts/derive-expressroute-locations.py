"""Refresh from https://learn.microsoft.com/en-us/azure/expressroute/expressroute-locations-providers

Download the English HTML. From the repository root, run
python3 scripts/derive-expressroute-locations.py locations.html > locations.json && mv locations.json src/lib/cost-models/expressroute-locations.json
"""
import json
from pathlib import Path
import re
import sys
import xml.etree.ElementTree as ET


def tables(source, start, end, count, headers):
    first = source.index(f'id="{start}"')
    section = source[first:source.index(f'id="{end}"', first)]
    parts = re.findall(r"<table\b[^>]*>.*?</table>", section, re.S)
    if len(parts) != count or section.count("<table") != count:
        raise ValueError(f"Check the {start} table count")
    for part in parts:
        # Parse only the Learn tables, which use line breaks between names.
        table = ET.fromstring(re.sub(r"<br\s*/?>", "\n", part))
        if [c.text for c in table.findall("./thead/tr/th")] != headers:
            raise ValueError(f"Changed columns in {start}")
        rows = table.findall("./tbody/tr")
        if not rows:
            raise ValueError(f"Missing rows in {start}")
        for row in rows:
            cells = ["".join(cell.itertext()).strip() for cell in row.findall("td")]
            if len(cells) != len(headers) or not cells[0]:
                raise ValueError(f"Incomplete row in {start}")
            labels = [node.text for node in row.findall("td")[-1].findall("code")]
            if labels and labels != cells[-1].splitlines():
                raise ValueError(f"Check changed provider separators at {cells[0]}")
            yield cells


def names(raw):
    # The source misplaces company suffixes in the Montreal and Tokyo lists.
    raw = raw.replace("Airgate Technologies\nInc. Aptum Technologies",
                      "Airgate Technologies Inc.\nAptum Technologies")
    raw = raw.replace("BroadBand Tower\nInc.", "BroadBand Tower, Inc.")
    values = {" ".join(line.split()) for line in raw.splitlines()} - {"", "✗", "✓", "—", "-"}
    if any(not any(c.isalnum() for c in name) or name == "Inc." for name in values):
        raise ValueError(f"Review provider names in {raw!r}")
    return sorted(values, key=str.casefold)


def derive(source):
    directory = {}
    commercial = tables(source, "global-commercial-azure", "national-cloud-environments", 6,
                        ["Location", "Address", "Zone", "Local Azure regions", "ER Direct", "Service providers"])
    for location, _, zone, _, _, providers in commercial:
        if location in directory or zone not in {"1", "2", "3", "4"}:
            raise ValueError(f"Duplicate location or unknown zone for {location}")
        directory[location] = dict(location=location, zone=int(zone), providers=names(providers))

    additional = tables(source, "connectivity-through-additional-service-providers",
                        "expressroute-system-integrators", 3, ["Location", "Exchange", "Connectivity providers"])
    for location, _, providers in additional:
        if location not in directory:
            print(f"No commercial zone for {location}, skipping exchange row", file=sys.stderr)
            continue
        candidates = names(providers)
        if "via" in directory[location] or not candidates:
            raise ValueError(f"Check exchange row for {location}")
        # An exchange list and a provider list do not establish individual pairings.
        directory[location]["via"] = candidates
    if len(directory) < 100 or sum("via" in row for row in directory.values()) < 20:
        raise ValueError("Check for incomplete commercial or exchange tables")
    return sorted(directory.values(), key=lambda row: row["location"].casefold())


if __name__ == "__main__":
    print(json.dumps(derive(Path(sys.argv[1]).read_text(encoding="utf-8")), ensure_ascii=False, indent=2))
