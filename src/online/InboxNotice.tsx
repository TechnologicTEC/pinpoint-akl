import { Link } from 'react-router';
import { MODE_NAMES } from '../features/party/modeText';
import { Button, cx, focusHeading } from '../ui';
import { useInbox } from './InboxProvider';
import { useOnline } from './OnlineProvider';

/** Under the header: the newest invitation to a party, one at a time. */
export function InboxNotice() {
  const online = useOnline();
  const { inbox, dismiss } = useInbox();
  // Only a player with friends can be invited.
  if (online.status !== 'online' || !online.profile.friends) return null;

  const [invite, ...others] = [...(inbox?.invites ?? [])].sort(
    (a, b) => Date.parse(b.sentAt) - Date.parse(a.sentAt),
  );

  function notNow() {
    // With the last one go the buttons, and the focus that is on one.
    if (others.length === 0) focusHeading();
    dismiss(invite.code);
  }

  return (
    // There before anything is in it, so that what comes is read out. It never takes the focus.
    <div
      role="status"
      data-testid={invite ? 'inbox-notice' : undefined}
      className={cx(invite && 'border-y border-line bg-surface')}
    >
      {invite && (
        <div className="shell flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-2">
          <p className="min-w-0 flex-1 basis-64 wrap-break-word">
            <span className="font-extrabold">{invite.from.nickname}</span> invited you to a party:{' '}
            {MODE_NAMES[invite.mode]} on {invite.mapName}.
            {others.length > 0 && (
              <span className="text-ink-muted">
                {' '}
                {others.length === 1
                  ? '1 more invitation is waiting.'
                  : `${others.length} more invitations are waiting.`}
              </span>
            )}
          </p>
          <div className="flex gap-3">
            <Link
              to={`/party/${invite.code}`}
              className="inline-flex min-h-11 items-center justify-center rounded-control bg-accent px-5 font-bold text-on-accent no-underline hover:bg-accent-hover active:bg-accent-pressed"
            >
              Join
            </Link>
            <Button variant="secondary" onClick={notNow}>
              Not now
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
