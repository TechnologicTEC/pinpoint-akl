import type { ReactNode } from 'react';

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
        <p className="mt-3">
          Solo games are stored only in this browser, so clearing your browser data removes them.
        </p>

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
