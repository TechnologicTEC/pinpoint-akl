"""Sample the candidate pool along public roads and write public/data/candidates.json.

Usage: python -I build_candidates.py <segments.parquet> <out.json>

The input comes from fetch_overture.py, and build_seeds.py decides which roads are public streets.
The random seed is fixed, so the same input always gives the same file.
"""

import json
import random
import sys
from pathlib import Path

import numpy as np
import shapely

# -I leaves the folder of this script off the import path.
sys.path.append(str(Path(__file__).resolve().parent))
sys.dont_write_bytecode = True
from build_seeds import FROM_NZTM, MAP_BOUNDS, QUOTAS, read_roads  # noqa: E402

RANDOM_SEED = 1
TOTAL_POINTS = 20_000
MAP_MINIMUM = 1500
SPACING_M = 60
# Kept on top of SPACING_M to cover rounding and how NZTM distances differ from great-circle ones.
SPACING_MARGIN_M = 0.5
# The distance between the positions along a road that a point can be taken from.
STEP_M = 2


def road_positions(lines: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Evenly spaced positions along every road, in road order: NZTM (x, y) and (lat, lng)."""
    lengths = shapely.length(lines)
    counts = np.ceil(lengths / STEP_M).astype(int)
    first_of_road = np.repeat(np.cumsum(counts) - counts, counts)
    fractions = (np.arange(counts.sum()) - first_of_road + 0.5) / np.repeat(counts, counts)
    points = shapely.line_interpolate_point(
        np.repeat(lines, counts), fractions, normalized=True
    )
    xy = shapely.get_coordinates(points)
    lng, lat = FROM_NZTM.transform(xy[:, 0], xy[:, 1])
    return xy, np.round(np.column_stack([lat, lng]), 6)


def inside_mask(slug: str, latlng: np.ndarray) -> np.ndarray:
    south, west, north, east = MAP_BOUNDS[slug]
    lat, lng = latlng[:, 0], latlng[:, 1]
    return (lat >= south) & (lat <= north) & (lng >= west) & (lng <= east)


class Spaced:
    """Chosen positions, no two too close, found again through a grid of cells one spacing wide."""

    def __init__(self, x: list[float], y: list[float]):
        self.x = x
        self.y = y
        self.cell_m = SPACING_M + SPACING_MARGIN_M
        self.cells: dict[tuple[int, int], list[int]] = {}
        self.chosen: list[int] = []

    def copy(self) -> "Spaced":
        other = Spaced(self.x, self.y)
        other.cells = {cell: list(indices) for cell, indices in self.cells.items()}
        other.chosen = list(self.chosen)
        return other

    def try_add(self, index: int) -> bool:
        x, y = self.x[index], self.y[index]
        column, row = int(x // self.cell_m), int(y // self.cell_m)
        for near_column in (column - 1, column, column + 1):
            for near_row in (row - 1, row, row + 1):
                for other in self.cells.get((near_column, near_row), ()):
                    if (x - self.x[other]) ** 2 + (y - self.y[other]) ** 2 < self.cell_m**2:
                        return False
        self.cells.setdefault((column, row), []).append(index)
        self.chosen.append(index)
        return True

    def fill(self, members: np.ndarray, mask: np.ndarray, quota: int) -> int:
        """Add from `members`, which `mask` holds, until `quota` chosen positions are in `mask`."""
        count = int(mask[self.chosen].sum())
        for index in members.tolist():
            if count >= quota:
                break
            count += self.try_add(index)
        return count


def choose(xy: np.ndarray, latlng: np.ndarray, rng: random.Random) -> list[int]:
    """The positions that make up the pool, as indices."""
    order = list(range(len(xy)))
    rng.shuffle(order)
    shuffled = np.array(order)
    spaced = Spaced(xy[:, 0].tolist(), xy[:, 1].tolist())

    # The small maps first, so that they are not starved of space by the large ones.
    for slug in QUOTAS:
        mask = inside_mask(slug, latlng)
        trial = spaced.copy()
        if trial.fill(shuffled[mask[shuffled]], mask, MAP_MINIMUM) < MAP_MINIMUM:
            # Random order leaves gaps too short to use. Going along each road packs tighter.
            trial = spaced.copy()
            trial.fill(np.flatnonzero(mask), mask, MAP_MINIMUM)
        spaced = trial

    # The rest from anywhere, so in proportion to road length.
    spaced.fill(shuffled, inside_mask("auckland", latlng), TOTAL_POINTS)
    return spaced.chosen


def deal(latlng: np.ndarray, rng: random.Random) -> np.ndarray:
    """Order the pool so that any prefix of 8 x n points holds about n points of each map.

    The maps take turns in spec order, and each turn takes the next point inside that map that no
    earlier turn has taken. The All Auckland map holds every point, so all of them are dealt.
    """
    order = list(range(len(latlng)))
    rng.shuffle(order)
    shuffled = np.array(order)
    queues = [iter(shuffled[inside_mask(slug, latlng)[shuffled]].tolist()) for slug in MAP_BOUNDS]
    dealt: dict[int, None] = {}  # A set that keeps the order its members were added in.
    while len(dealt) < len(latlng):
        for queue in queues:
            index = next((i for i in queue if i not in dealt), None)
            if index is not None:
                dealt[index] = None
    return latlng[list(dealt)]


def main() -> None:
    segments_path, out = sys.argv[1:3]
    roads, release = read_roads(segments_path)
    xy, latlng = road_positions(np.array([road.line for road in roads]))
    # The download holds whole segments, so some roads run past the edge of the All Auckland map.
    in_bounds = inside_mask("auckland", latlng)
    xy, latlng = xy[in_bounds], latlng[in_bounds]

    rng = random.Random(RANDOM_SEED)
    pool = deal(latlng[choose(xy, latlng, rng)], rng)
    with open(out, "w", encoding="utf-8") as file:
        json.dump({"release": release, "points": pool.tolist()}, file, separators=(",", ":"))
        file.write("\n")

    print(f"{len(roads)} usable segments, {len(pool)} candidates written to {out}")
    for slug in MAP_BOUNDS:
        count = int(inside_mask(slug, pool).sum())
        short = f"  short of {MAP_MINIMUM}" if count < MAP_MINIMUM else ""
        print(f"{slug:12} {count:6}{short}")


if __name__ == "__main__":
    main()
