import type { Ref } from 'react';
import { Link } from 'react-router';
import { Roadside } from './Roadside';
import { Sign } from './Sign';
import type { SoloState } from './soloMachine';

type GameErrorNoticeProps = {
  error: Extract<SoloState, { phase: 'error' }>;
  homeRef: Ref<HTMLAnchorElement>;
};

/** The end of the road: the game cannot be shown or cannot go on. */
export function GameErrorNotice({ error, homeRef }: GameErrorNoticeProps) {
  return (
    <div data-testid="game-error" role="alert" className="absolute inset-0 overflow-y-auto bg-page">
      <Roadside
        sign={
          <Sign className="px-5 py-6 text-center">
            <h2 className="text-3xl md:text-4xl">
              {error.code === 'unknown_game' ? 'Game not found' : 'Game stopped'}
            </h2>
          </Sign>
        }
      >
        <div className="mx-auto min-h-[34dvh] max-w-md pt-2 text-center">
          <p className="text-lg">{error.message}</p>
          <p className="mt-5">
            <Link
              ref={homeRef}
              to="/"
              className="inline-flex min-h-11 items-center rounded-sm px-1 font-bold"
            >
              Back to home
            </Link>
          </p>
        </div>
      </Roadside>
    </div>
  );
}
