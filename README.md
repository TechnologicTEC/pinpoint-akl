# Pinpoint AKL

A street-view guessing game set in Auckland. You are dropped on a street somewhere in Tāmaki
Makaurau, you pin where you think you are on a map, and the closer your pin the more you score: up to
5,000 points a round, over five rounds. "Pinpoint AKL" is a working title.

- Play it: <https://technologictec.github.io/pinpoint-akl/>
- Code: <https://github.com/TechnologicTEC/pinpoint-akl>

The site is for a general audience and is not directed at children.

Anyone can play without signing up. [The server](#the-server) adds leaderboards, a daily challenge,
challenge links, Suburb Streak, [party play](#party-play), [ranked duels](#ranked-duels),
[maps made by players](#community-maps), [a medal for each suburb](#explorer-medals) and
[friends](#friends).

## Keys in a round

| Key | What it does | When |
| --- | --- | --- |
| Space or Enter | Presses the main button: **Guess**, then **Next round** | Always |
| R | Goes back to the start | **Moving** |
| Z | Takes the last step back | **Moving** |
| C | Marks the spot. The next C goes back to it and lifts the mark | **Moving** |
| N | Turns to face north | **Moving** and **No moving** |

They work in solo games, Suburb Streak, parties and ranked duels. R, Z, C and N have buttons too.

## Run it on your computer

You need [Node.js](https://nodejs.org/) 22 or newer. In the project folder:

```sh
npm ci
npm run dev
```

Then open the address it prints, usually <http://localhost:5173/>.

Run this way, the site has no server unless you add its settings (listed in `.env.example`). Solo
games work, and the pages that need the server say so.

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
7. Publish the site again: under **Actions > Deploy**, open the latest run with a green tick and
   choose **Re-run all jobs**.

The key ends up inside the published site, where anyone can read it. The two restrictions are what
stop other people using it.

### Costs and caps

Each month Google gives 5,000 Street View panoramas and 10,000 maps free. A visit to the game screen
uses one panorama and up to two maps, however far you walk. A visit to the map maker uses one map,
and one panorama if the player chooses **See the street**.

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

## The server

The published site uses a [Supabase](https://supabase.com/dashboard) project on the free plan, in
Sydney. It adds:

- a guest account for every visitor, made automatically, with no sign-up or email. Each guest gets
  a nickname they can change, and a profile with XP, levels and badges
- leaderboards for each map and movement setting
- a daily challenge: the same streets for everyone, with one go each
- challenge links, to send someone the same streets
- Suburb Streak: pick the right suburb as many times in a row as you can
- parties: up to ten friends on the same streets at the same time
- ranked duels: a match against a player with a similar rating, and a board for each month
- community maps: players make their own maps, and others play and like them
- explorer medals: bronze, silver or gold in each suburb, on a map of them all
- friends: add a player by nickname and invite them to your party
- if you [set it up](#let-players-keep-their-progress-with-google), a way for guests to keep their
  progress with Google

An official map goes online once it has 150 places with Street View. Until then, its games stay in
the player's browser.

### Turn on guest accounts

Do this once, in the Supabase dashboard:

1. Under **Authentication > Sign In / Providers**, allow anonymous sign-ins. Without this nobody
   gets a guest account, and the site says online features are unavailable.
2. Under **Authentication > Rate Limits**, set anonymous sign-ins per hour to 300. The limit is
   counted for each network address, so everyone on one school or office network shares it.

### Fill the location pool

The server deals games from a pool of places that have been checked for Street View. You fill it
from your own browser. It takes about an hour and is free: it only looks places up, which Google
does not charge for.

First [set up the Google key](#set-up-the-google-key) and check that the live game shows real
streets. Without a key, the page won't start checking.

1. Open <https://technologictec.github.io/pinpoint-akl/#/admin/pool>.
2. Type the one-time code you were given into **Owner's code** and choose **Claim**. The code works
   once and expires after 14 days.
3. Choose **Load suburbs** and wait for **Suburbs loaded** to reach 284 of 284.
4. Choose **Start**. Leave the tab open, and don't let the computer sleep, until the page says
   **Finished**.

The **Maps** table shows how each map is going, and says **online** once a map is ready. **Pause**
stops the run and **Start** carries on from what has been saved. If something goes wrong, the page
says so, and you can choose **Start** again.

Your owner access belongs to the guest account in that browser, so use the same browser next time.
If you clear its data, you need a new code.

Open the page again now and then. **Stale locations waiting** counts places that players have
reported as broken, and **Start** checks them again. One player can take ten places a day out of
play this way, and no more.

### Let players keep their progress with Google

This is optional, and the site works without it. A guest's progress belongs to one browser, and is
lost if they clear its data. With Google set up, a guest can keep it and open the same account on
another device. The server then holds the name, email address and picture address that Google gives
it for each player who uses it. The About page tells players so. It costs nothing.

In the [Google Cloud console](https://console.cloud.google.com/):

1. Set up the OAuth consent screen. Choose **External**, and only the basic email and profile
   scopes, which need no review by Google.
2. Press **Publish app**. Until you do, only the test users you list can sign in.
3. Create an OAuth client of type **Web application** with:
   - the authorised JavaScript origin `https://technologictec.github.io`
   - the authorised redirect URI `https://dxankznwlqezzfgdrrot.supabase.co/auth/v1/callback`

In the Supabase dashboard, under **Authentication**:

4. Set the **Site URL** to `https://technologictec.github.io/pinpoint-akl/`, and add the same
   address as a redirect URL.
5. Turn on the **Google** provider, with the client's ID and secret.
6. Turn on **manual linking**.

The secret goes only into the Supabase dashboard. Never put it in a chat or in this repository.

There is nothing to change or publish on the site. Until the Google provider is on, a guest's
profile only says that their progress lives in this browser. Once it is on, the profile also has the
button **Keep my progress with Google**. If the button answers that this isn't switched on for the
site yet, step 6 is missing. Google's page will name the `supabase.co` address, because changing
that needs a paid custom domain.

### When the server is full

A free database holds 500 MB. The server checks its size every hour, and above 420 MB it takes
nothing new: no games, challenges, matches, maps or places. The site says so. Solo games on official
maps can still be played, and stay in the player's browser. Everything already saved stays, and
games under way can be finished.

To see the size, open your organisation's **Usage** page in the Supabase dashboard and look for
**Database size**. Once it is under 420 MB again, the site takes new games within the hour. Making
room takes a change to the database or a paid plan.

### If the server goes to sleep

A free Supabase project is paused after a week without requests. The **Keep alive** workflow
(`.github/workflows/keepalive.yml`) pings the server every day to stop that. GitHub can switch off
scheduled workflows in a repository with no changes for 60 days, so after a quiet spell, check under
**Actions** that it is still running.

If the server is paused anyway, or cannot be reached, people can still play solo games. The site
shows a notice, and those games stay in their browser. Everything else waits until the server is
back. To wake it, open the project in the Supabase dashboard and choose **Restore**.

## Party play

A party is a group of up to ten people who play live, on the same streets at the same time. There is
nothing new for you to set up: it uses the same server, guest accounts and location pool as the rest
of the site.

To play, open **Party** and choose **Start a party**. Whoever starts it is the host, who picks the
mode, the map and the round time, and starts each match. To invite people, either:

- choose **Copy invite link** and send them the link, or
- read out the six-character party code, which they type in under **Party**.

Nobody has to sign up. Someone who arrives during a match watches it, and plays in the next one. A
player who reloads the page comes back to the same round. Closing the page is not leaving: to go for
good, choose **Leave party**, which is there in the lobby and during a match. If the host's page has
been closed for a minute and a half, anyone else can choose **Take over as host**.

There are five modes:

- **Live Classic** (2 to 10 players): everyone plays the same rounds, and the highest total wins.
- **Duel** (2 players): each starts with 6,000 health, the lower score in a round costs health, and
  whoever runs out loses.
- **Team Duel** (2 to 6 players): a duel between two teams, where a team scores as well as its best
  guess.
- **Last One Standing** (3 to 10 players): the lowest scorer goes out each round, or the lowest two
  while more than six are in. If scores are level, whoever guessed later goes out. The last player
  in wins.
- **Suburb Survival** (3 to 10 players): everyone has three lives, and a pin in the wrong suburb, or
  no pin, costs one. From round 6 the farthest pin costs a life too, even in the right suburb. If a
  round would put everyone out, the closest pin stays in. The last player in wins.

A round ends as soon as everyone has guessed, or when its time runs out. A pin that was placed but not
confirmed by then counts as the guess. In the two duels, the first guess also leaves the others only a
short time to make theirs. A match in which nobody guesses has no winner and earns nobody any XP.

## Ranked duels

Under **Ranked**, a player chooses **Find a match** and is paired with somebody of a similar rating.
The longer the wait, the wider the search, and after a minute anyone will do. The match is a Duel on
**All Auckland**, **Moving**, with 60 seconds a round.

- **Ratings** start at 1,000. A win puts yours up and a loss puts it down, by more when the result
  is a surprise.
- **Divisions** go by rating: Bronze, then Silver from 900, Gold from 1,100, Platinum from 1,300 and
  Diamond from 1,500.
- **Seasons** are calendar months. The board lists the 50 highest ratings among players who have had
  a ranked match that month. Ratings carry on from one month to the next.
- **Leaving** a match counts as a loss. Closing the tab isn't leaving, but the match goes on without
  you.
- **No result:** if Street View won't load for one of the players, nobody's rating changes and
  nobody earns XP. A player can have that twice a day. From the third time, it counts as leaving.

The same two players meet at most five times a day.

## Community maps

Anyone can make a map, guests included: under **Maps**, choose **Make a map**, name it and click the
streets where rounds can start. Each place has to be in Auckland, within 25 m of Street View and at
least 30 m from the map's other places. With five places it can be published. Then it is on the list
for everyone, who can play it alone, in a party, as a challenge or as a Suburb Streak. To change a
published map, its maker takes it off the list first.

A player can have 20 maps, with up to 500 places each, and can add 10 maps and 1,000 places a day.
Games on community maps earn XP, but no medals and no leaderboard places, because a map's maker
knows every answer.

Names and descriptions go through a word filter, but nobody reviews the maps and there is no report
button, so look at **Maps** now and then. To take one down, open the **SQL Editor** in the Supabase
dashboard and run this, with the code from the end of the map's link (after `?map=`) in place of
`abcd2345`:

```sql
update app.maps set removed_at = now() where slug = 'abcd2345' and kind = 'community';
```

The map is gone for everyone at once, its maker included. Games already under way on it can be
finished.

## Explorer medals

A player's best round in a suburb earns its medal: bronze from 2,500 points, silver from 4,000 and
gold from 4,750. **Explore** shows them on a map and in a table. Rounds on official maps count,
whether solo, in the daily, a challenge, a party or a ranked duel, and so do games from before there
were medals. Suburb Streak and community maps don't count.

## Friends

On **Friends**, linked at the foot of every page and from your profile, type a player's nickname to
ask them: all of it, but capitals don't matter. Once they accept, each can invite the other from a
party's lobby. The invitation shows at the top of the page the friend has open, though not over a
game, and lasts 10 minutes. A player who is turned down isn't told. Each player can have 100 friends
and send 20 requests a day.

## How publishing works

Every push to the `main` branch runs the **CI** workflow (`.github/workflows/ci.yml`), which also
checks pull requests. The site is published only after CI passes on `main`: the **Deploy** workflow
(`.github/workflows/deploy.yml`) then builds it and publishes it to GitHub Pages. If CI fails, the
live site stays as it was. If the live site already has a later commit, as when two pushes finish in
the other order, **Deploy** skips the older one. Starting **Deploy** by hand does neither check.

The build takes the server's address and publishable key from `deploy/site.env` (both are public
values) and the Google key from the repository secret. Without the secret, the published site shows
the sample views. In the repository's **Settings > Pages**, the source must be **GitHub Actions**.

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

The server has its own checks. They need [Docker](https://www.docker.com/) and run against a copy of
the server on your computer, never the real one:

```sh
npm run stack:up         # start the local server (the first run downloads about 4 GB)
npm run test:server      # the server's rules
npm run test:e2e:server  # plays the game in a real browser, against the local server
npm run stack:down       # stop the local server and discard its data
```

The browser test needs the same Chromium and port 4173, and empties the local database. CI runs
these checks too, so you only need them to test a change before you push it.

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
  press Enter. A pin appears in the middle of the map, where a crosshair showed.
- **R** returns you to the start (in **Moving**) and **N** turns you to face north (in **Moving** and
  **No moving**).
- In **Moving**, walk on a few times with the mouse. **Z** takes you back one step at a time,
  looking the way you were. **C** marks a spot, and after you walk on, **C** again brings you back
  to it.
- The links on the **About and credits** page open.

Once the server is set up and the pool is filled, also check:

- A normal visit never shows the "Online features are unavailable" notice.
- **Leaderboards:** finish a five-round solo game on a map that is online. Open **Leaderboards**,
  choose the same map and movement, and your nickname is there with your best score.
- **Daily:** play it to the end (it needs the **All Auckland** map online). Open **Daily** again: it
  shows your score and offers no second go.
- **Challenge link:** under **Choose a map and settings**, pick a map that is online, choose
  **Challenge a friend**, then **Copy link**. Open the link in another browser: it offers the same
  challenge.
- **Suburb Streak:** the suburb named after each guess is the one the street is really in.

For party play, use two devices, such as a computer and a phone:

- Start a party on one and open its invite link on the other. Each shows both players within a couple
  of seconds, without reloading.
- Play **Live Classic**. A round ends as soon as both of you have guessed, without waiting for the
  clock.
- Reload the page on one device in the middle of a round. It returns to the same round, with the
  clock still running.
- Play on to the end. After the results of the last round, both devices show the final standings.
- Choose **Back to lobby** on the host's device. Both devices return to the lobby.
- In the lobby, change **Mode** to **Duel** and play until one of you has no health left. One device
  says "You won!" and the other names the winner.
- Choose **Back to lobby** again before you try another mode.

For ranked duels, maps, medals and friends, use two devices again:

- **Ranked:** choose **Find a match** on both. They get each other within a few seconds. Play to the
  end: the winner's rating goes up, the loser's goes down, and both are on the month's board.
- **Making a map:** click a road, and the place is added. Click in the middle of the harbour, and it
  is refused. **See the street** shows the street you clicked. Add five places, publish the map and
  play it on the other device.
- **Friends:** add one device's player from the other, accept, and start a party. Choose **Invite**,
  and the invitation shows on the other device within a couple of seconds.
- **Explore:** it shows medals from games you have already played.

Once Google is set up, also check:

- On your profile, **Keep my progress with Google** brings you back to the same nickname, and the
  profile says that your progress is kept.
- In a second browser, the same button says that the Google account already has progress here and
  offers a switch. **Switch to that account** opens your first profile.

## Rebuild the location and suburb data

The places in browser-only games (`src/data/seedLocations.ts`), the places the pool page checks
(`public/data/candidates.json`) and the suburb outlines (`data/geo/suburbs.geojson`) are built by
the Python scripts in `scripts/data` from open data. All three are committed, so you only rebuild
them to get newer data. You need Python 3.12 or newer, Node.js and about 1 GB of disk. Follow
[`scripts/data/README.md`](scripts/data/README.md).

## Data credits

- Contains data sourced from the LINZ Data Service licensed for reuse under CC BY 4.0 (simplified)
- Road data © OpenStreetMap contributors, via Overture Maps Foundation, ODbL

The site shows these on its About page. [`data/geo/README.md`](data/geo/README.md) records the
sources and licences.
