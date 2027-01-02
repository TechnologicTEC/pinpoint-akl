import type { ReactNode } from 'react';
import { useOnline } from '../../online/OnlineProvider';

const CREDITS = [
  'Contains data sourced from the LINZ Data Service licensed for reuse under CC BY 4.0 (simplified)',
  'Road data © OpenStreetMap contributors, via Overture Maps Foundation, ODbL',
];

function NewTabLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

/** What becomes of a visitor's games, which depends on whether this copy of the site has a server. */
function GamesKept() {
  if (useOnline().status === 'off') {
    return (
      <p className="mt-3">
        Games are stored only in this browser, so clearing your browser data removes them.
      </p>
    );
  }
  return (
    <>
      <p className="mt-3">
        There is no sign-up. On your first visit the game server makes you a guest account with a
        nickname, and only this browser can open it. The server keeps your nickname, your games with
        every guess and score, and your XP, badges and streaks. Other players can see your nickname,
        your profile and your scores on leaderboards and challenges.
      </p>
      <p className="mt-3">
        Clearing your browser data does not delete what the server keeps, but a guest loses the way
        back to it.
      </p>
      <p className="mt-3">
        Where your profile offers it, you can keep your progress with Google, which opens the same
        account on any device. The server then also keeps the name, email address and picture
        address that Google gives it. They are used only to sign you in, and other players never see
        them.
      </p>
      <p className="mt-3">
        Some games stay in this browser and never reach the server: games on a map that isn’t online
        yet, and games started while the server can’t be reached. Clearing your browser data removes
        those.
      </p>
    </>
  );
}

export function AboutPage() {
  return (
    <div data-testid="about-page" className="shell pt-8 pb-16 sm:pt-12">
      <div className="max-w-[60ch]">
        <h1>About and credits</h1>
        <p className="mt-3 text-lg text-ink-muted">
          Pinpoint AKL is a street-view guessing game set in Tāmaki Makaurau Auckland. You land on a
          street, pin where you think you are, and score more the closer you get.
        </p>

        <h2 className="mt-9">Maps and Street View</h2>
        <p className="mt-3">
          This game uses Google Maps Platform. Your use of its maps and Street View is subject to the{' '}
          <NewTabLink href="https://maps.google.com/help/terms_maps.html">
            Google Maps/Google Earth Additional Terms of Service
          </NewTabLink>{' '}
          and the{' '}
          <NewTabLink href="https://policies.google.com/privacy">Google Privacy Policy</NewTabLink>.
        </p>

        <h2 className="mt-9">Data credits</h2>
        <ul className="mt-3 space-y-2">
          {CREDITS.map((credit) => (
            <li key={credit}>{credit}</li>
          ))}
        </ul>

        <h2 className="mt-9">Good to know</h2>
        <p className="mt-3">
          This site is for a general audience and is not directed at children.
        </p>

        <h2 className="mt-9">Your games and account</h2>
        <GamesKept />

        <h2 className="mt-9">Source</h2>
        <p className="mt-3">
          Curious how it works? Have a look at the{' '}
          <a href="https://github.com/TechnologicTEC/pinpoint-akl">source code on GitHub</a>.
        </p>
      </div>
    </div>
  );
}

export default AboutPage;
