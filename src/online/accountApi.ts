import type { AccountApi, AccountOutcome } from './account';
import type { AuthError, GoogleAuth, GoogleTrip } from './client';
import type { GoogleReturn } from './googleReturn';

/** Why a trip to Google did not begin. */
export class AccountError extends Error {
  constructor(public outcome: AccountOutcome) {
    super(outcome);
    this.name = 'AccountError';
  }
}

// The note says which trip a code in the address belongs to, and so that there was one at all.
const NOTE_KEY = 'pinpoint.google';
const NOTE_LIFE_MS = 3_600_000;
type Intent = 'link' | 'switch';

const SETTINGS_LIMIT_MS = 8_000;

const OUTCOMES: Record<string, AccountOutcome> = {
  identity_already_exists: 'taken',
  access_denied: 'cancelled',
};
const outcomeOf = (code: string | undefined): AccountOutcome => OUTCOMES[code ?? ''] ?? 'failed';

type AccountDeps = {
  auth: GoogleAuth['auth'];
  url: string;
  publishableKey: string;
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  location: Pick<Location, 'origin' | 'pathname' | 'reload'>;
  returned: GoogleReturn; // what the address held when the page was opened
  fetch?: typeof fetch;
  now?: () => number; // epoch ms
};

/**
 * Keeps a guest's progress with Google. `back` settles once a trip that has just ended is dealt
 * with, and never rejects: until then nobody should be signed in.
 */
export function createAccountApi({
  auth,
  url,
  publishableKey,
  storage,
  location,
  returned,
  fetch = globalThis.fetch,
  now = Date.now,
}: AccountDeps): AccountApi & { back: Promise<AccountOutcome | null> } {
  /** Which trip the player was on, if it began within the hour. The note is good for one return. */
  function takeNote(): Intent | null {
    try {
      const note: unknown = JSON.parse(storage.getItem(NOTE_KEY) ?? 'null');
      storage.removeItem(NOTE_KEY);
      const { intent, at } = (note ?? {}) as { intent?: unknown; at?: unknown };
      if (intent !== 'link' && intent !== 'switch') return null;
      const age = now() - Number(at);
      return age >= 0 && age <= NOTE_LIFE_MS ? intent : null;
    } catch {
      storage.removeItem(NOTE_KEY);
      return null;
    }
  }

  async function comeBack(): Promise<AccountOutcome | null> {
    if (!returned) return null;
    const intent = takeNote();
    if (!intent) return null;
    if ('error' in returned) return outcomeOf(returned.error);
    try {
      const { error } = await auth.exchangeCodeForSession(returned.code);
      if (error) return outcomeOf(error.code);
      return intent === 'link' ? 'linked' : 'switched';
    } catch {
      return 'failed';
    }
  }

  async function leave(
    intent: Intent,
    go: (trip: GoogleTrip) => Promise<{ error: AuthError | null }>,
  ): Promise<void> {
    let code: string | undefined;
    try {
      storage.setItem(NOTE_KEY, JSON.stringify({ intent, at: now() }));
      const { error } = await go({
        provider: 'google',
        options: { redirectTo: location.origin + location.pathname },
      });
      if (!error) return;
      code = error.code;
    } catch {
      // Failed like any other. What was thrown says nothing that the player could use.
    }
    storage.removeItem(NOTE_KEY);
    throw new AccountError(code === 'manual_linking_disabled' ? 'not_set_up' : outcomeOf(code));
  }

  async function askIfReady(): Promise<boolean> {
    try {
      const answer = await fetch(`${url.replace(/\/$/, '')}/auth/v1/settings`, {
        headers: { apikey: publishableKey },
        signal: AbortSignal.timeout(SETTINGS_LIMIT_MS),
      });
      if (!answer.ok) return false;
      const settings = (await answer.json()) as { external?: { google?: unknown } };
      return settings.external?.google === true;
    } catch {
      return false;
    }
  }

  const back = comeBack();
  let untold: Promise<AccountOutcome | null> = back;
  let ready: Promise<boolean> | null = null;

  return {
    back,
    googleReady: () => (ready ??= askIfReady()),
    keepProgress: () => leave('link', (trip) => auth.linkIdentity(trip)),
    switchAccount: () => leave('switch', (trip) => auth.signInWithOAuth(trip)),
    async signOut() {
      try {
        // An error in the answer means that the server was not told. The session is gone from this
        // browser all the same, before anything is sent.
        await auth.signOut({ scope: 'local' });
      } catch {
        throw new AccountError('failed');
      }
      location.reload();
    },
    takeOutcome() {
      const outcome = untold;
      untold = Promise.resolve(null);
      return outcome;
    },
  };
}
