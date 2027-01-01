import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/context';
import { DEFAULT_SETTINGS, type GameApi } from '../../lib/types';
import { fakeApi, TEST_MAPS } from '../../test/helpers';
import { useStartGame } from './useStartGame';

describe('useStartGame', () => {
  it('starts the game of a challenge when given its slug', async () => {
    const startGame = vi
      .fn<GameApi['startGame']>()
      .mockResolvedValue({ gameId: 'g-1', map: TEST_MAPS[0], settings: DEFAULT_SETTINGS });
    const api = fakeApi({ startGame });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <ApiProvider api={api}>
        <MemoryRouter>{children}</MemoryRouter>
      </ApiProvider>
    );
    const { result } = renderHook(useStartGame, { wrapper });

    await act(async () => result.current.start('west', DEFAULT_SETTINGS, 'abcd2345'));

    expect(startGame).toHaveBeenCalledExactlyOnceWith('west', DEFAULT_SETTINGS, 'abcd2345');
  });
});
