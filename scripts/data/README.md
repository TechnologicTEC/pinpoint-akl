# Data scripts

These scripts build two committed files. Nothing here runs when the site is built.

| Script | Writes |
| --- | --- |
| `fetch_overture.py` | a local copy of the Auckland road segments, not committed |
| `build_suburbs.py` | `data/geo/suburbs.geojson` |
| `build_seeds.py` | `src/data/seedLocations.ts` |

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

npm test -- src/data
```

`fetch_overture.py` takes the newest Overture release. The committed seeds came from `2026-12-16.0`;
add `--release 2026-12-16.0` to ask for that one. Overture deletes old releases, so it will not be
there for long. Behind a proxy, set `HTTPS_PROXY` and `SSL_CERT_FILE`.

## When you regenerate the seeds

- The same inputs always give the same file. A new Overture release gives a completely different set,
  with new ids.
- The quotas give about 387 locations on average, because one location counts towards every map it
  is in. The tests ask for at least 400. `RANDOM_SEED` in `build_seeds.py` was picked because it gives
  401 with the release above. With another release the total will probably be lower, so raise a quota
  or try other random seeds.
- The bounds of the official maps are copied from `src/data/maps.ts`. If they change there, change
  them in all three scripts.
