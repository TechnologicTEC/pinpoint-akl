# Map data

## `suburbs.geojson`

The 284 suburbs (202), localities (33) and islands (49) inside the All Auckland bounds.

- **Source:** NZ Suburbs and Localities, from Toitū Te Whenua Land Information New Zealand (LINZ).
- **Licence:** [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- **Taken from:** `boundaries-pip.fgb` in release `boundaries-au202611-nz20261201` of
  [`jxeeno/anz-admin-pmtiles`](https://github.com/jxeeno/anz-admin-pmtiles/releases/tag/boundaries-au202611-nz20261201).
- **Changes made:** clipped to the All Auckland bounds (south -37.12, west 174.45, north -36.55,
  east 175.2), simplified by up to 5 m (Douglas-Peucker) and rounded to six decimals.

Each feature has these properties:

| Property | Meaning |
| --- | --- |
| `id` | the id in the release, for example `nz-sal:2960` |
| `name` | the official name, with macrons |
| `kind` | `suburb`, `locality` or `island` |
| `aliases` | other names for the same area; can be empty |

The polygons stop at the shoreline, so bridges and some foreshore roads are in none of them.

## Road data

The seed locations in `src/data/seedLocations.ts` and the candidate pool in
`public/data/candidates.json` are points on public roads.

- **Source:** the transportation segments of Overture Maps, derived from OpenStreetMap.
- **Licence:** [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
- **Release:** `2026-12-16.0`.

The candidate pool has at least 1,500 points inside each official map, except where the roads cannot
give that many 60 m apart:

| Map | Candidates |
| --- | --- |
| `city-centre` | 1101 |

## Credits to show in the site

- Contains data sourced from the LINZ Data Service licensed for reuse under CC BY 4.0 (simplified)
- Road data © OpenStreetMap contributors, via Overture Maps Foundation, ODbL

[`scripts/data/README.md`](../../scripts/data/README.md) says how to rebuild these files.
