"""Sample the game's seed locations along public roads and write src/data/seedLocations.ts.

Usage: python -I build_seeds.py <segments.parquet> <suburbs.geojson> <out.ts>

The first input comes from fetch_overture.py and the second from build_suburbs.py. The random seed
is fixed, so the same inputs always give the same file.
"""

import json
import math
import random
import sys
from dataclasses import dataclass
from itertools import accumulate

import numpy as np
import pyarrow.parquet as pq
import pyproj
import shapely

RANDOM_SEED = 5  # Not a lucky pick: 0 to 19 all give enough locations. See README.md.
EARTH_RADIUS_M = 6371008.8  # Same as src/lib/geo.ts.

ROAD_CLASSES = {
    "residential", "living_street", "unclassified", "tertiary", "secondary", "primary",
}  # fmt: skip
UNPAVED_SURFACES = {"unpaved", "gravel", "dirt"}
# The travel modes in an access restriction that cover an ordinary car.
GENERAL_TRAFFIC = {"vehicle", "motor_vehicle", "car"}

MIN_SEGMENT_M = 60
SEGMENT_SPAN = (0.2, 0.8)
SPACING_M = 250
CITY_CENTRE_SPACING_M = 150
MAX_SUBURB_DISTANCE_M = 150
MAX_DRAWS_PER_MAP = 200_000

# South, west, north, east of the official maps in src/data/maps.ts. The `north` map is left out on
# purpose: it was added later and draws on the places already inside All Auckland, and a ninth entry
# here would change the order of the candidate pool.
MAP_BOUNDS = {
    "auckland": (-37.12, 174.45, -36.55, 175.2),
    "city-centre": (-36.865, 174.745, -36.835, 174.785),
    "central": (-36.94, 174.68, -36.83, 174.87),
    "north-shore": (-36.83, 174.68, -36.68, 174.8),
    "west": (-36.97, 174.5, -36.78, 174.7),
    "south": (-37.12, 174.72, -36.92, 175.0),
    "east": (-36.95, 174.85, -36.84, 175.0),
    "waiheke": (-36.85, 174.98, -36.75, 175.2),
}
# Filled in this order, so that the small maps are not starved of space by the large ones.
QUOTAS = {
    "city-centre": 40,
    "waiheke": 30,
    "east": 60,
    "north-shore": 85,
    "west": 85,
    "south": 95,
    "central": 110,
}
ELSEWHERE_QUOTA = 60

TO_NZTM = pyproj.Transformer.from_crs(4326, 2193, always_xy=True)
FROM_NZTM = pyproj.Transformer.from_crs(2193, 4326, always_xy=True)


@dataclass
class Seed:
    road: str
    suburb: str
    lat: float
    lng: float


@dataclass
class Road:
    name: str
    line: shapely.LineString  # NZTM, in metres.


def to_nztm(geometries):
    return shapely.transform(
        geometries, lambda xy: np.column_stack(TO_NZTM.transform(xy[:, 0], xy[:, 1]))
    )


def inside(slug: str, lat: float, lng: float) -> bool:
    south, west, north, east = MAP_BOUNDS[slug]
    return south <= lat <= north and west <= lng <= east


def haversine_m(a: Seed, lat: float, lng: float) -> float:
    lat1, lat2 = math.radians(a.lat), math.radians(lat)
    half_lat = math.sin((lat2 - lat1) / 2)
    half_lng = math.sin(math.radians(lng - a.lng) / 2)
    h = half_lat**2 + math.cos(lat1) * math.cos(lat2) * half_lng**2
    return 2 * EARTH_RADIUS_M * math.asin(min(1, math.sqrt(h)))


def closes_to_public(restriction: dict) -> bool:
    """Whether an Overture access restriction keeps the public from driving the road at all."""
    when = restriction["when"] or {}
    if when.get("heading"):  # One direction only, which is how a one-way street is recorded.
        return False
    if when.get("mode") and not GENERAL_TRAFFIC & set(when["mode"]):
        return False
    if restriction["access_type"] == "denied":
        return not when.get("vehicle")  # A size or weight limit still lets cars through.
    # Allowed, but only for a purpose (customers, destination...) or for some people (private...).
    return bool(when.get("using") or when.get("recognized"))


def is_public_street(row: dict) -> bool:
    flags = {value for rule in row["road_flags"] or [] for value in rule["values"]}
    surfaces = {rule["value"] for rule in row["road_surface"] or []}
    return (
        row["subtype"] == "road"
        and row["class"] in ROAD_CLASSES
        and bool(row["names"] and row["names"]["primary"])
        and row["subclass"] != "link"
        and not flags & {"is_tunnel", "is_link", "is_under_construction"}
        and not surfaces & UNPAVED_SURFACES
        and not any(map(closes_to_public, row["access_restrictions"] or []))
    )


def read_roads(path: str) -> tuple[list[Road], str]:
    table = pq.read_table(path)
    release = table.schema.metadata[b"overture_release"].decode()
    # Sorted by id, because the order of the rows in the download is not fixed.
    rows = sorted(filter(is_public_street, table.to_pylist()), key=lambda row: row["id"])
    lines = to_nztm(shapely.from_wkb([row["geometry"] for row in rows]))
    roads = [
        Road(row["names"]["primary"], line)
        for row, line in zip(rows, lines)
        if line.length >= MIN_SEGMENT_M
    ]
    return roads, release


class Suburbs:
    def __init__(self, path: str):
        with open(path, encoding="utf-8") as file:
            features = json.load(file)["features"]
        self.names = [feature["properties"]["name"] for feature in features]
        self.tree = shapely.STRtree(
            to_nztm(
                np.array([shapely.geometry.shape(feature["geometry"]) for feature in features])
            )
        )

    def name_near(self, lat: float, lng: float) -> str | None:
        """The suburb the point is in, or else the nearest one within reach."""
        point = shapely.Point(TO_NZTM.transform(lng, lat))
        nearest = self.tree.query_nearest(point, max_distance=MAX_SUBURB_DISTANCE_M)
        return self.names[min(nearest)] if len(nearest) else None


class Sampler:
    def __init__(self, roads: list[Road], suburbs: Suburbs):
        self.random = random.Random(RANDOM_SEED)
        self.roads = roads
        self.suburbs = suburbs
        self.seeds: list[Seed] = []

    def fill(self, label: str, quota: int, accepts) -> None:
        """Add seeds until `quota` of them, counting earlier ones, are where `accepts` says."""
        count = sum(accepts(seed.lat, seed.lng) for seed in self.seeds)
        cumulative_lengths = list(accumulate(road.line.length for road in self.roads))
        for _ in range(MAX_DRAWS_PER_MAP):
            if count >= quota:
                return
            [road] = self.random.choices(self.roads, cum_weights=cumulative_lengths)
            seed = self.try_point(road, self.random.uniform(*SEGMENT_SPAN), accepts)
            if seed:
                self.seeds.append(seed)
                count += 1
        sys.exit(f"{label}: only {count} of {quota} seeds after {MAX_DRAWS_PER_MAP} draws")

    def try_point(self, road: Road, fraction: float, accepts) -> Seed | None:
        point = road.line.interpolate(fraction, normalized=True)
        lng, lat = (round(value, 6) for value in FROM_NZTM.transform(point.x, point.y))
        if not accepts(lat, lng):
            return None
        spacing_m = CITY_CENTRE_SPACING_M if inside("city-centre", lat, lng) else SPACING_M
        if any(haversine_m(seed, lat, lng) <= spacing_m for seed in self.seeds):
            return None
        suburb = self.suburbs.name_near(lat, lng)
        return Seed(road.name, suburb, lat, lng) if suburb else None


def sample(roads: list[Road], suburbs: Suburbs) -> list[Seed]:
    sampler = Sampler(roads, suburbs)
    for slug, quota in QUOTAS.items():
        sampler.fill(slug, quota, lambda lat, lng, slug=slug: inside(slug, lat, lng))
    sampler.fill(
        "elsewhere",
        ELSEWHERE_QUOTA,
        lambda lat, lng: inside("auckland", lat, lng)
        and not any(inside(slug, lat, lng) for slug in QUOTAS),
    )
    return sampler.seeds


def ts_string(text: str) -> str:
    return "'" + text.replace("\\", "\\\\").replace("'", "\\'") + "'"


def to_typescript(seeds: list[Seed], release: str) -> str:
    entries = "\n".join(
        f"  {{ id: 'seed-{number:03d}', name: {ts_string(f'{seed.road}, {seed.suburb}')}, "
        f"lat: {seed.lat}, lng: {seed.lng} }},"
        for number, seed in enumerate(seeds, start=1)
    )
    return f"""\
// Generated by scripts/data/build_seeds.py. Do not edit by hand: see scripts/data/README.md.
//
// Points sampled at random along the centrelines of public roads across Auckland. Each one is the
// answer of a round, and the street view is looked up from it. `name` (road, suburb) is for
// debugging and is never shown during a round. A seed belongs to every official map whose bounds
// contain it.
//
// Road data © OpenStreetMap contributors, via Overture Maps Foundation, ODbL (release {release}).
// Contains data sourced from the LINZ Data Service licensed for reuse under CC BY 4.0 (simplified).
export type SeedLocation = {{ id: string; name: string; lat: number; lng: number }};

export const SEED_LOCATIONS: readonly SeedLocation[] = [
{entries}
];
"""


def main() -> None:
    segments_path, suburbs_path, out = sys.argv[1:4]
    roads, release = read_roads(segments_path)
    seeds = sample(roads, Suburbs(suburbs_path))
    with open(out, "w", encoding="utf-8") as file:
        file.write(to_typescript(seeds, release))

    print(f"{len(roads)} usable segments, {len(seeds)} seeds written to {out}")
    for slug in MAP_BOUNDS:
        print(f"{slug:12} {sum(inside(slug, seed.lat, seed.lng) for seed in seeds):4}")


if __name__ == "__main__":
    main()
