import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { MapPlace } from '../../lib/types';
import { PlaceList } from './PlaceList';
import { mapPlace, mapPlaces } from './testMaps';

function setup(places: MapPlace[], props: { selectedId?: number | null; editable?: boolean } = {}) {
  const handlers = { onSelect: vi.fn(), onRemove: vi.fn(), onSeeStreet: vi.fn() };
  const view = (now: MapPlace[]) => (
    <PlaceList
      places={now}
      selectedId={props.selectedId ?? null}
      editable={props.editable ?? true}
      removing={false}
      {...handlers}
    />
  );
  const { rerender } = render(view(places));
  return {
    ...handlers,
    user: userEvent.setup(),
    show: (now: MapPlace[]) => rerender(view(now)),
  };
}

describe('PlaceList', () => {
  it('lists the places in order with their suburbs, and how many there are', () => {
    setup([...mapPlaces(2), mapPlace(3, { suburbName: null })]);

    expect(screen.getByRole('heading', { name: '3 places' })).toBeInTheDocument();
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      '1. Suburb 1',
      '2. Suburb 2',
      '3. Outside the suburbs',
    ]);
  });

  it('says how to begin when there are none', () => {
    setup([]);
    expect(screen.getByText(/Click the map/)).toBeInTheDocument();
  });

  it('selects the place that is pressed', async () => {
    const { onSelect, user } = setup(mapPlaces(2));
    await user.click(screen.getByRole('button', { name: '2. Suburb 2' }));
    expect(onSelect).toHaveBeenCalledWith(2);
  });

  it('offers to remove the selected place and to see its street', async () => {
    const places = mapPlaces(2);
    const { onRemove, onSeeStreet, user } = setup(places, { selectedId: 2 });
    const item = within(screen.getAllByRole('listitem')[1]);
    expect(item.getByRole('button', { name: '2. Suburb 2' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await user.click(item.getByTestId('map-see-street'));
    await user.click(item.getByRole('button', { name: 'Remove' }));

    expect(onSeeStreet).toHaveBeenCalledWith(places[1]);
    expect(onRemove).toHaveBeenCalledWith(2);
  });

  it('says what to do about a stale place, and marks it in the list', () => {
    setup([mapPlace(1, { stale: true }), mapPlace(2)], { selectedId: 1 });

    expect(screen.getByRole('button', { name: /1\. Suburb 1.*Not loading/ })).toBeInTheDocument();
    expect(
      screen.getByText('Players say this street doesn’t load. Remove it, or add one nearby.'),
    ).toBeInTheDocument();
  });

  it('removes nothing from a published map, but still shows its streets', () => {
    setup(mapPlaces(2), { selectedId: 1, editable: false });

    expect(screen.queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument();
    expect(screen.getByTestId('map-see-street')).toBeInTheDocument();
  });

  it('moves the focus to its heading when the place with the focus goes', async () => {
    const { show, user } = setup(mapPlaces(2), { selectedId: 2 });
    await user.click(screen.getByRole('button', { name: 'Remove' }));

    show(mapPlaces(1));

    expect(screen.getByRole('heading', { name: '1 place' })).toHaveFocus();
  });
});
