import { useLeaveParty } from '../features/party/useLeaveParty';
import { Button } from '../ui';

type LeaveButtonProps = {
  leave: () => Promise<void>;
  /** The page to go to afterwards. */
  to?: string;
  label?: string;
};

/** The way out of a party that has no match running, so it does not ask first. */
export function LeaveButton({ leave, to = '/party', label = 'Leave party' }: LeaveButtonProps) {
  const { leaving, go } = useLeaveParty(leave, to);

  return (
    <Button variant="secondary" data-testid="lobby-leave" busy={leaving} onClick={go}>
      {leaving ? 'Leaving…' : label}
    </Button>
  );
}
