import type { HTMLAttributes, ReactNode, Ref } from 'react';
import { Link } from 'react-router';
import { Button } from '../ui';
import { Roadside } from './Roadside';
import { Sign } from './Sign';
import type { SoloState } from './soloMachine';
import { ANSWERED_ELSEWHERE } from './text';

const LINK = 'inline-flex min-h-11 items-center rounded-sm px-1 font-bold';

type NoticeProps = Omit<HTMLAttributes<HTMLDivElement>, 'className' | 'title'> & {
  title: string;
  children: ReactNode;
};

/** A notice over the whole screen: a sign with its heading, and what to do about it below. */
function Notice({ title, children, ...rest }: NoticeProps) {
  return (
    <div {...rest} className="absolute inset-0 overflow-y-auto bg-page">
      <Roadside
        sign={
          <Sign className="px-5 py-6 text-center">
            <h2 className="text-3xl md:text-4xl">{title}</h2>
          </Sign>
        }
      >
        <div className="mx-auto min-h-[34dvh] max-w-md pt-2 text-center">{children}</div>
      </Roadside>
    </div>
  );
}

type GameErrorNoticeProps = {
  error: Extract<SoloState, { phase: 'error' }>;
  homeRef: Ref<HTMLAnchorElement>;
};

/** The end of the road: the game cannot be shown or cannot go on. */
export function GameErrorNotice({ error, homeRef }: GameErrorNoticeProps) {
  return (
    <Notice
      data-testid="game-error"
      role="alert"
      title={error.code === 'unknown_game' ? 'Game not found' : 'Game stopped'}
    >
      <p className="text-lg">{error.message}</p>
      <p className="mt-5">
        <Link ref={homeRef} to="/" className={LINK}>
          Back to home
        </Link>
      </p>
    </Notice>
  );
}

type ElsewhereNoticeProps = {
  continueRef: Ref<HTMLButtonElement>;
  onContinue: () => void;
};

/** The game went on in another tab. It waits here until the player asks for what comes next. */
export function ElsewhereNotice({ continueRef, onContinue }: ElsewhereNoticeProps) {
  return (
    <Notice title={ANSWERED_ELSEWHERE}>
      <p className="text-lg">Continue when you’re ready to carry on here.</p>
      <Button ref={continueRef} size="lg" className="mt-4 w-full" onClick={onContinue}>
        Continue
      </Button>
      <p className="mt-3">
        <Link to="/play" className={LINK}>
          Leave game
        </Link>
      </p>
    </Notice>
  );
}
