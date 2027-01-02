import { Button } from '../../ui';

type WaitingForHostProps = {
  hostName: string;
  /** The server has not heard from the host for a while. */
  hostAway: boolean;
  /** What is said while the host is there. */
  children: string;
  claiming?: boolean;
  onClaim: () => void;
};

/** Who the others wait for. Once that host is away, any of them can take over. */
export function WaitingForHost(props: WaitingForHostProps) {
  const { hostName, hostAway, children, claiming, onClaim } = props;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <p role="status" className="text-lg font-bold">
        {hostAway ? `${hostName} is away.` : children}
      </p>
      {hostAway && (
        <Button variant="secondary" data-testid="claim-host" busy={claiming} onClick={onClaim}>
          Take over as host
        </Button>
      )}
    </div>
  );
}
