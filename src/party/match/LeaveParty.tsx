import { useState, type ReactNode } from 'react';
import { useLeaveParty } from '../../features/party/useLeaveParty';
import { LeaveQuestion } from '../../game/LeaveQuestion';
import { PLATE, PLATE_BUTTON } from '../../game/plate';
import { Sign } from '../../game/Sign';

type LeavePartyProps = {
  onLeave: () => Promise<void>;
  label?: string;
  question?: string;
  /** The page to go to afterwards. */
  to?: string;
  /** What else is on the sign, beside the button. It makes way for the question. */
  children?: ReactNode;
};

/** The way out of a party, or of a ranked match, while the match is running. It asks first. */
export function LeaveParty(props: LeavePartyProps) {
  const { onLeave, label = 'Leave party', question = 'Leave this party?', to, children } = props;
  const { leaving, go } = useLeaveParty(onLeave, to);
  const [asking, setAsking] = useState(false);
  const [refocus, setRefocus] = useState(false);

  return (
    <Sign>
      {leaving ? (
        <p role="status" className="grid min-h-11 place-items-center px-4 font-extrabold">
          Leaving…
        </p>
      ) : asking ? (
        <LeaveQuestion
          question={question}
          stayText="Stay"
          onLeave={go}
          onStay={(hadFocus) => {
            setRefocus(hadFocus);
            setAsking(false);
          }}
        />
      ) : (
        <div className={PLATE}>
          {children}
          <button
            type="button"
            data-testid="match-leave"
            autoFocus={refocus}
            onClick={() => setAsking(true)}
            className={PLATE_BUTTON}
          >
            {label}
          </button>
        </div>
      )}
    </Sign>
  );
}
