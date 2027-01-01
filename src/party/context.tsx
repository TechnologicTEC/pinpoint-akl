import { createContext, useContext, type ReactNode } from 'react';
import type { PartyApi } from '../lib/partyTypes';

const PartyContext = createContext<PartyApi | null>(null);

/** `api` is null when no server is configured. There are no parties then. */
export function PartyProvider({ api, children }: { api: PartyApi | null; children: ReactNode }) {
  return <PartyContext value={api}>{children}</PartyContext>;
}

/** For what is shown only when a server is configured. */
export function useParty(): PartyApi {
  const api = useContext(PartyContext);
  if (!api) throw new Error('useParty must be used inside a PartyProvider that has an api');
  return api;
}
