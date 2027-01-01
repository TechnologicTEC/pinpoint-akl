# Pinpoint AKL

A street-view guessing game set in Auckland. You are dropped on a street somewhere in Tāmaki
Makaurau, you pin where you think you are on a map, and the closer your pin the more you score: up to
5,000 points a round, over five rounds. "Pinpoint AKL" is a working title.

- Play it: <https://technologictec.github.io/pinpoint-akl/>
- Code: <https://github.com/TechnologicTEC/pinpoint-akl>

The site is for a general audience and is not directed at children.

There is no server yet. Games are saved only in the player's browser.

## Run it on your computer

You need [Node.js](https://nodejs.org/) 22 or newer. In the project folder:

```sh
npm ci
npm run dev
```

Then open the address it prints, usually <http://localhost:5173/>.

## Sample views or Google Street View

The game can run with real Google Street View and maps, or with built-in sample views (a drawn
harbour and a plain grid) that need no key and cost nothing.

| What is set | What you see |
| --- | --- |
| No Google key | Sample views |
| A Google key | Google Street View and maps |
| A Google key and `VITE_MAPS_PROVIDER=mock` | Sample views |

To try Google on your computer, create a file called `.env.local` in the project folder with this
line, using your own key:

```sh
VITE_GOOGLE_MAPS_API_KEY=your-key-here
```

Restart `npm run dev` after changing it. Git ignores every `.env` file except `.env.example`, which
lists the settings and stays empty. Never put a real key in any other file.

## Set up the Google key

Do this once, in the [Google Cloud console](https://console.cloud.google.com/).

1. Create a project and link a billing account to it. Google Maps will not work without one.
2. Under **APIs & Services**, enable **Maps JavaScript API**.
3. Under **APIs & Services > Credentials**, create an API key.
4. Restrict the key. Under **Application restrictions**, choose **Websites** and add:
   - `https://technologictec.github.io/*`
   - `http://localhost:5173/*` (`npm run dev`)
   - `http://localhost:4173/*` (`npm run preview`)

   Leave `/pinpoint-akl/` off the first one. Browsers usually tell other sites only the host you are
   on, so a rule with a path can block the game.
5. Under **API restrictions**, choose **Restrict key** and tick **Maps JavaScript API** only.
6. In the GitHub repository, go to **Settings > Secrets and variables > Actions**, choose **New
   repository secret**, name it `VITE_GOOGLE_MAPS_API_KEY` and paste the key as its value.
7. Publish the site again: under **Actions > Deploy**, open the latest run and choose **Re-run all
   jobs**.

The key ends up inside the published site, where anyone can read it. The two restrictions are what
stop other people using it.

### Costs and caps

Each month Google gives 5,000 Street View panoramas and 10,000 maps free. A visit to the game screen
uses one panorama and up to two maps, however far you walk.

A free-trial billing account cannot be charged, and cannot change quotas. Once you upgrade to a paid
account, heavy traffic can cost money, and **no setting is known to stop Street View charges on its
own**. Do all three of these straight away:

1. **Set a low per-day cap.** In the console, open the Maps JavaScript API's **Quotas** page and set
   its per-day limit to 150. (5,000 free panoramas over 31 days is 161 a day.) Google counts this
   quota in map loads and says a panorama is not one, so the cap limits maps but may not limit Street
   View. When the cap is reached, maps or Street View may look dark and marked "For development
   purposes only" until the next day.
2. **Set a budget alert.** Under **Billing > Budgets & alerts**, create a small monthly budget, such
   as $1, with email alerts. An alert only tells you about a charge, sometimes hours later. It does
   not stop anything.
3. **Check the real use.** Every week at first, and after any busy day, open **Billing > Reports**,
   group by SKU and look at **Dynamic Street View**. This is what Google bills from. The Quotas page
   is not.

If Street View use nears 5,000 in a month, or an alert arrives, disable the Maps JavaScript API in
the console. That stops the charges, and the game, until you enable it again.

## How publishing works

Every push to the `main` branch runs the **Deploy** workflow (`.github/workflows/deploy.yml`). It
builds the site, adds the key from the repository secret and publishes to GitHub Pages. In the
repository's **Settings > Pages**, the source must be **GitHub Actions**.

Without the secret, the published site shows the sample views.

The **CI** workflow (`.github/workflows/ci.yml`) checks every push and pull request. Publishing does
not wait for it, so look for a green tick on a change before you merge it into `main`.

## Check a change

```sh
npm run lint      # code style
npm test          # unit tests
npm run build     # type check and production build, into dist/
npm run test:e2e  # plays the game in a real browser
```

Before the first `npm run test:e2e`, fetch its browser with `npx playwright install chromium`. The
run builds the site with sample views, so it never uses your Google key's allowance. It needs port
4173 to be free, and saves pictures of the screens in `e2e/screenshots/`.

If you already have a Chromium you want to use instead, set `PW_CHROMIUM_PATH` to its program file.

## What to check on the live site

Automated tests use the sample views, so only you can check how real Street View behaves. After the
key is added, and after any change to the game screen:

- The game shows real streets. If it says "Sample view", the key did not reach the build.
- **Fixed view** (choose it under **Choose a map and settings**): nothing moves, turns or zooms,
  whether you drag, scroll, pinch, click or use the keyboard.
- **No moving**: the walk keys (up arrow, down arrow, W and S) do nothing, but you can still turn.
- The guess map grows when you point at it (on a phone, **Open map** opens it), keeps its place as it
  does, and shows your pin.
- After a guess, the markers for the answer and your pin appear with a line between them. After the
  fifth round, all five appear.
- With the keyboard only: press Tab until **Place pin at map centre** appears on the guess map, then
  press Enter. A pin appears in the middle of the map.
- **R** returns you to the start (in **Moving**) and **N** turns you to face north (in **Moving** and
  **No moving**).
- The links on the **About and credits** page open.

## Rebuild the location and suburb data

The places in the game (`src/data/seedLocations.ts`) and the suburb outlines
(`data/geo/suburbs.geojson`) are built by the Python scripts in `scripts/data` from open data. Both
files are committed, so you only rebuild them to get newer data. You need Python 3.12 or newer,
Node.js and about 1 GB of disk. Follow [`scripts/data/README.md`](scripts/data/README.md).

## Data credits

- Contains data sourced from the LINZ Data Service licensed for reuse under CC BY 4.0 (simplified)
- Road data © OpenStreetMap contributors, via Overture Maps Foundation, ODbL

The site shows these on its About page. [`data/geo/README.md`](data/geo/README.md) records the
sources and licences.
