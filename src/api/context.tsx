import { createContext, useContext, type ReactNode } from 'react';
import type { GameApi } from '../lib/types';

const ApiContext = createContext<GameApi | null>(null);

export function ApiProvider({ api, children }: { api: GameApi; children: ReactNode }) {
  return <ApiContext value={api}>{children}</ApiContext>;
}

export function useApi(): GameApi {
  const api = useContext(ApiContext);
  if (!api) throw new Error('useApi must be used inside an ApiProvider');
  return api;
}
