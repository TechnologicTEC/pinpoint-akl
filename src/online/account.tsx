import { createContext, useContext, type ReactNode } from 'react';

/** How a trip to Google ended. */
export type AccountOutcome =
  | 'linked'
  | 'switched'
  | 'taken' // the Google account already has a player of its own here
  | 'cancelled'
  | 'not_set_up'
  | 'failed';

export interface AccountApi {
  googleReady(): Promise<boolean>; // asks the server once; false on any failure
  // These two leave for Google, and reject with an AccountError when they cannot.
  keepProgress(): Promise<void>; // to link this account
  switchAccount(): Promise<void>; // to sign in to the other account
  signOut(): Promise<void>; // of this browser only, then loads the page again
  takeOutcome(): Promise<AccountOutcome | null>; // how the last trip ended, once
}

const AccountContext = createContext<AccountApi | null>(null);

/** `api` is null when no server is configured. There is nothing to sign in to then. */
export function AccountProvider({
  api,
  children,
}: {
  api: AccountApi | null;
  children: ReactNode;
}) {
  return <AccountContext value={api}>{children}</AccountContext>;
}

export function useAccount(): AccountApi | null {
  return useContext(AccountContext);
}
