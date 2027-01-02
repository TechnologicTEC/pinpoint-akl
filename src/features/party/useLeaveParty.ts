import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';

/** Leaves the party, then goes to the party page, or to another. */
export function useLeaveParty(
  leave: () => Promise<void>,
  to = '/party',
): { leaving: boolean; go: () => void } {
  const navigate = useNavigate();
  const [leaving, setLeaving] = useState(false);

  // A player who has gone elsewhere while leaving is not brought back.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function leaveAndGo() {
    setLeaving(true);
    await leave();
    if (mounted.current) await navigate(to);
  }

  return { leaving, go: () => void leaveAndGo() };
}
