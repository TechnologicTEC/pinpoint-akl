import { Link } from 'react-router';
import { DEFAULT_SETTINGS } from '../../lib/types';
import { Alert, Button, Wordmark } from '../../ui';
import { DEFAULT_MAP_SLUG, useStartGame } from '../play/useStartGame';
import { HarbourScene } from './HarbourScene';

const STEPS = [
  {
    title: 'Look around',
    text: 'You land at street level somewhere in Auckland. Hunt for clues: a street sign, a dairy, a maunga on the skyline.',
  },
  {
    title: 'Drop your pin',
    text: 'Open the map and pin the spot where you think you’re standing.',
  },
  {
    title: 'Score by distance',
    text: 'The closer your pin, the more you score: up to 5,000 points a round, over five rounds.',
  },
];

export function HomePage() {
  const { start, starting, error } = useStartGame();

  return (
    <>
      <section>
        <div className="shell pt-8 pb-4 sm:pt-14">
          <h1 className="text-display">
            <Wordmark mark={false} />
          </h1>
          <p className="mt-5 max-w-[32ch] text-xl sm:text-2xl">
            Get dropped on a street somewhere in Tāmaki Makaurau Auckland, then pin where you think
            you are.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-x-7 gap-y-4">
            <Button
              size="lg"
              data-testid="play-now"
              busy={starting}
              onClick={() => start(DEFAULT_MAP_SLUG, DEFAULT_SETTINGS)}
            >
              {starting ? 'Starting…' : 'Play now'}
            </Button>
            <Link to="/play" className="inline-flex min-h-11 items-center font-bold">
              Choose a map and settings
            </Link>
          </div>
          {error && <Alert className="mt-5 max-w-md">{error}</Alert>}
        </div>
        <HarbourScene />
      </section>

      <section className="flex-1 bg-sunken">
        <div className="shell pt-6 pb-16">
          <h2 id="how-it-works">How it works</h2>
          <ol
            role="list"
            aria-labelledby="how-it-works"
            className="mt-7 grid gap-x-10 gap-y-7 lg:grid-cols-3"
          >
            {STEPS.map((step, index) => (
              <li key={step.title} className="grid grid-cols-[2.75rem_1fr] gap-x-4">
                <span aria-hidden="true" className="text-5xl leading-none font-black text-selected">
                  {index + 1}
                </span>
                <div>
                  <h3 className="text-xl">{step.title}</h3>
                  <p className="mt-1.5 max-w-[38ch] text-ink-muted">{step.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>
    </>
  );
}

export default HomePage;
