"""Build data/geo/suburbs.geojson from the LINZ NZ Suburbs and Localities layer.

Usage: python -I build_suburbs.py <boundaries-pip.fgb> <out.geojson>

Keeps the land features inside the All Auckland bounds, clips them to the bounds and simplifies them
with mapshaper, run through npx (Node.js is needed). mapshaper simplifies the line that two
neighbours share once, so the suburbs still meet exactly.
"""

import json
import subprocess
import sys
import tempfile
from collections import Counter, defaultdict
from pathlib import Path

import pyogrio
import shapely

# The bounds of the "auckland" map in src/data/maps.ts.
SOUTH, WEST, NORTH, EAST = -37.12, 174.45, -36.55, 175.2
KINDS = {"Suburb": "suburb", "Locality": "locality", "Island": "island"}
MAPSHAPER = "mapshaper@0.8.41"
SIMPLIFY_M = 5
COLUMNS = ["id", "name", "additional_name", "subtype", "class", "country", "source_type"]


def polygons_only(geometry: shapely.Geometry) -> shapely.Geometry:
    """Drop the stray points and lines that clipping and repairing can leave behind."""
    polygon_types = ("Polygon", "MultiPolygon")
    if geometry.geom_type in polygon_types:
        return geometry
    return shapely.union_all(
        [part for part in shapely.get_parts(geometry) if part.geom_type in polygon_types]
    )


def split_aliases(additional_name: str | None) -> list[str]:
    return [alias.strip() for alias in (additional_name or "").split(",") if alias.strip()]


def read_features(source: str) -> list[dict]:
    bounds = shapely.box(WEST, SOUTH, EAST, NORTH)
    meta, _, geometries, columns = pyogrio.raw.read(
        source, bbox=(WEST, SOUTH, EAST, NORTH), columns=COLUMNS
    )
    parts = defaultdict(list)
    properties = {}
    for geometry, *values in zip(shapely.from_wkb(geometries), *columns):
        row = dict(zip(meta["fields"], values))
        if (row["country"], row["subtype"], row["class"]) != ("NZ", "locality", "land"):
            continue
        clipped = polygons_only(shapely.make_valid(geometry).intersection(bounds))
        if clipped.area == 0:
            continue
        parts[row["id"]].append(clipped)
        properties[row["id"]] = {
            "id": row["id"],
            "name": row["name"],
            "kind": KINDS[row["source_type"]],
            "aliases": split_aliases(row["additional_name"]),
        }
    features = []
    for feature_id, pieces in parts.items():
        merged = pieces[0] if len(pieces) == 1 else shapely.union_all(pieces)
        geometry = polygons_only(shapely.make_valid(shapely.set_precision(merged, 1e-7)))
        features.append(
            {
                "type": "Feature",
                "properties": properties[feature_id],
                "geometry": shapely.geometry.mapping(geometry),
            }
        )
    features.sort(key=lambda feature: (feature["properties"]["name"], feature["properties"]["id"]))
    return features


def simplify(features: list[dict], out: Path) -> None:
    with tempfile.TemporaryDirectory() as folder:
        full = Path(folder) / "full.geojson"
        full.write_text(
            json.dumps({"type": "FeatureCollection", "features": features}, ensure_ascii=False),
            encoding="utf-8",
        )
        # No -clean step: it moves boundaries.
        subprocess.run(
            [
                "npx", "--yes", MAPSHAPER, str(full),
                "-simplify", "dp", f"interval={SIMPLIFY_M}", "keep-shapes",
                "-o", str(out.resolve()), "format=geojson", "precision=0.000001", "force",
            ],
            check=True,
            cwd=folder,
        )  # fmt: skip


def main() -> None:
    source, out = sys.argv[1], Path(sys.argv[2])
    features = read_features(source)
    simplify(features, out)
    kinds = Counter(feature["properties"]["kind"] for feature in features)
    print(f"{len(features)} features {dict(kinds)}, {out.stat().st_size} bytes written to {out}")


if __name__ == "__main__":
    main()
