import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { MODE_LIMITS } from '../../lib/partyTypes';
import { DEFAULT_SETTINGS, GameError } from '../../lib/types';
import { RequireOnline } from '../../online/RequireOnline';
import { useParty } from '../../party/context';
import { Alert, Button, Card } from '../../ui';
import { DEFAULT_MAP_SLUG } from '../play/useStartGame';
import { actionErrorText } from './modeText';

const CODE_LENGTH = 6;

function failureMessage(error: unknown): string {
  const code = error instanceof GameError ? error.code : 'unexpected';
  // Here it is a day's worth of parties that has run out, not a moment's patience.
  if (code === 'rate_limited') return 'That’s enough parties for today. Try again tomorrow.';
  return actionErrorText(code);
}

/** Makes a lobby with the usual choices, which its host can change once there. */
function StartParty() {
  const party = useParty();
  const navigate = useNavigate();
  const inFlight = useRef(false);
  const [making, setMaking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A party that is made after the player has gone from the page is not opened.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function create() {
    if (inFlight.current) return;
    inFlight.current = true;
    setMaking(true);
    setError(null);
    try {
      const { lobby } = await party.createLobby('classic', DEFAULT_MAP_SLUG, {
        ...DEFAULT_SETTINGS,
        timeLimitS: MODE_LIMITS.classic.defaultLimitS,
      });
      if (mounted.current) await navigate(`/party/${lobby.code}`);
    } catch (reason) {
      inFlight.current = false;
      setMaking(false);
      setError(failureMessage(reason));
    }
  }

  return (
    <Card as="section">
      <h2>Start a new one</h2>
      <p className="mt-2 text-ink-muted">
        You’ll be the host: you choose the mode and the map, and you say when to begin.
      </p>
      <Button
        size="lg"
        data-testid="party-create"
        className="mt-5 w-full"
        busy={making}
        onClick={() => void create()}
      >
        {making ? 'Starting…' : 'Start a party'}
      </Button>
      {error && <Alert className="mt-4">{error}</Alert>}
    </Card>
  );
}

function JoinParty() {
  const navigate = useNavigate();
  const fieldId = useId();
  const errorId = useId();
  const [code, setCode] = useState('');
  const [short, setShort] = useState(false);

  function join(event: FormEvent) {
    event.preventDefault();
    if (code.length < CODE_LENGTH) return setShort(true);
    void navigate(`/party/${encodeURIComponent(code)}`);
  }

  return (
    <Card as="section">
      <h2>Join a friend’s</h2>
      <p className="mt-2 text-ink-muted">Ask them for their code, or open the link they sent.</p>
      <form onSubmit={join} className="mt-5">
        <label htmlFor={fieldId} className="block font-extrabold">
          Party code
        </label>
        <div className="mt-2 flex gap-3">
          <input
            id={fieldId}
            data-testid="party-code"
            type="text"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            value={code}
            aria-invalid={short}
            aria-describedby={short ? errorId : undefined}
            onChange={(event) => {
              // No maxLength on the field: it would cut a pasted code before its spaces are gone.
              const typed = event.target.value.replace(/\s/g, '').toUpperCase();
              setCode(typed.slice(0, CODE_LENGTH));
              setShort(false);
            }}
            className="min-h-14 w-full min-w-0 rounded-control border border-line-strong bg-sunken px-3 text-xl font-extrabold tracking-[0.2em] text-ink aria-invalid:border-danger"
          />
          <Button type="submit" size="lg" variant="secondary" data-testid="party-join">
            Join
          </Button>
        </div>
        {short && (
          <Alert className="mt-3">
            <p id={errorId}>A party code has six characters.</p>
          </Alert>
        )}
      </form>
    </Card>
  );
}

export function PartyHomePage() {
  return (
    <div className="shell pt-8 pb-16 sm:pt-12">
      <h1>Party</h1>
      <p className="mt-3 max-w-[46ch] text-lg text-ink-muted">
        Play live with your friends: the same streets for everyone, at the same time.
      </p>
      <div className="mt-8">
        <RequireOnline>
          {() => (
            <div className="grid gap-6 md:grid-cols-2 md:items-start">
              <StartParty />
              <JoinParty />
            </div>
          )}
        </RequireOnline>
      </div>
    </div>
  );
}
