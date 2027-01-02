import { useState } from 'react';
import { useLeaveParty } from '../../features/party/useLeaveParty';
import { LeaveQuestion } from '../../game/LeaveQuestion';
import { PLATE_BUTTON } from '../../game/plate';
import { Sign } from '../../game/Sign';

/** The way out of a party while its match is running. It asks first. */
export function LeaveParty({ onLeave }: { onLeave: () => Promise<void> }) {
  const { leaving, go } = useLeaveParty(onLeave);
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
          question="Leave this party?"
          stayText="Stay"
          onLeave={go}
          onStay={(hadFocus) => {
            setRefocus(hadFocus);
            setAsking(false);
          }}
        />
      ) : (
        <button
          type="button"
          data-testid="match-leave"
          autoFocus={refocus}
          onClick={() => setAsking(true)}
          className={PLATE_BUTTON}
        >
          Leave party
        </button>
      )}
    </Sign>
  );
}
