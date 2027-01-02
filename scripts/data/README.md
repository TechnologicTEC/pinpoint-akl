# Data scripts

These scripts build three committed files. Nothing here runs when the site is built.

| Script | Writes |
| --- | --- |
| `fetch_overture.py` | a local copy of the Auckland road segments, not committed |
| `build_suburbs.py` | `data/geo/suburbs.geojson` |
| `build_seeds.py` | `src/data/seedLocations.ts` |
| `build_candidates.py` | `public/data/candidates.json` |

Sources, licences and credit lines are in [`data/geo/README.md`](../../data/geo/README.md).

## Run them

You need Python 3.12 or newer, Node.js (the suburbs script runs mapshaper 0.8.41 through `npx`) and
about 1 GB of disk. Run everything from the root of the repository. Keep the downloads and the
Python environment outside it:

```sh
WORK="$HOME/pinpoint-akl-data"
mkdir -p "$WORK/suburbs" "$WORK/overture"

python3 -m venv "$WORK/venv"
"$WORK/venv/bin/pip" install -r scripts/data/requirements.txt

# Suburbs (538 MB download)
curl -L --fail -o "$WORK/suburbs/boundaries-pip.fgb" \
  https://github.com/jxeeno/anz-admin-pmtiles/releases/download/boundaries-au202611-nz20261201/boundaries-pip.fgb
echo "2b0eb9e0a20cf250322f89bbb47298a121a07b0193d1a989124e4698ab6c31a3  $WORK/suburbs/boundaries-pip.fgb" \
  | sha256sum --check
"$WORK/venv/bin/python" -I scripts/data/build_suburbs.py \
  "$WORK/suburbs/boundaries-pip.fgb" data/geo/suburbs.geojson

# Roads (about 30 MB)
"$WORK/venv/bin/python" -I scripts/data/fetch_overture.py "$WORK/overture/segments.parquet"

# Seeds, which need both of the above
"$WORK/venv/bin/python" -I scripts/data/build_seeds.py \
  "$WORK/overture/segments.parquet" data/geo/suburbs.geojson src/data/seedLocations.ts

# Candidate pool, which needs the roads
"$WORK/venv/bin/python" -I scripts/data/build_candidates.py \
  "$WORK/overture/segments.parquet" public/data/candidates.json

npm test -- src/data
```

`fetch_overture.py` takes the newest Overture release. The committed seeds and candidates came from
`2026-12-16.0`; add `--release 2026-12-16.0` to ask for that one. Overture deletes old releases, so it
will not be there for long. Behind a proxy, set `HTTPS_PROXY` and `SSL_CERT_FILE`.

## When you regenerate the seeds

- The same inputs always give the same file. A new Overture release gives a completely different set,
  with new ids.
- One location counts towards every map it is in, so the total changes a little with `RANDOM_SEED`.
  With the release above, every random seed from 0 to 19 gives between 470 and 485 locations. The
  tests ask for at least 430. If a later release falls below that, raise a quota instead of looking
  for a lucky random seed.
- The bounds of the official maps are copied from `src/data/maps.ts` into `MAP_BOUNDS` in
  `build_seeds.py`, which `build_candidates.py` imports. If they change there, change them here too.
- The `north` map (Hibiscus Coast and North) was added later and draws on the places already inside
  All Auckland. It is not in `MAP_BOUNDS` and has no quota, so the scripts still give the same files.

## When you regenerate the candidate pool

- A candidate's `ext_id` is its position in the list, counting from 1, and the server keeps its check
  results by `ext_id`. Do not replace the file once checking has started: saved results would no
  longer match their points.
- The maps take turns down the list, so checking it from the top fills all of them at a similar rate.
- The script prints how many candidates each map got. If a map is short of 1,500, record the number in
  [`data/geo/README.md`](../../data/geo/README.md) and in `src/data/candidatesFile.test.ts`.
- `build_candidates.py` takes the map bounds and the road rules from `build_seeds.py`.

## Which roads are left out

`is_public_street` in `build_seeds.py` decides. Two of its rules need explaining:

- Overture records a one-way street as an access restriction that denies one direction. Those streets
  stay. So do roads whose restrictions cover only other modes, such as buses or bicycles, or only
  vehicles over a size or weight.
- A road goes when a restriction denies cars in both directions, or allows them only for some people
  or purposes (private, permit holders, customers, destination, delivery, farm, forestry). It goes even
  if the restriction covers only part of the segment or part of the day.
