import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { medalFor, type SuburbRecord } from './medals';
import { SuburbTable } from './SuburbTable';

const suburb = (
  name: string,
  best: number | null,
  { aliases = [], playable = true }: { aliases?: string[]; playable?: boolean } = {},
): SuburbRecord => ({
  id: name,
  name,
  aliases,
  best,
  medal: best === null ? null : medalFor(best),
  playable,
});

const SUBURBS = [
  suburb('Ponsonby', 4120),
  suburb('Auckland Central', 2600, { aliases: ['CBD', 'Newton'] }),
  suburb('Ōrākei', 4800),
  suburb('Epsom', 1900),
  suburb('Devonport', null),
  suburb('Rakino Island', null, { playable: false }),
];

function renderTable(onChoose = vi.fn(), suburbs = SUBURBS) {
  render(<SuburbTable suburbs={suburbs} chosen={null} onChoose={onChoose} />);
  return userEvent.setup();
}

const names = () => screen.getAllByRole('rowheader').map((header) => header.textContent);
const rowOf = (name: string) => screen.getByRole('row', { name: new RegExp(name) });
const show = () => screen.getByRole('combobox', { name: 'Show' });
const search = () => screen.getByRole('searchbox', { name: 'Find a suburb' });

describe('SuburbTable', () => {
  it('lists every playable suburb by name, with its medal and best score', () => {
    renderTable();

    expect(names()).toEqual(['Auckland Central', 'Devonport', 'Epsom', 'Ōrākei', 'Ponsonby']);
    const expectCells = (name: string, medal: string, best: string) => {
      const row = within(rowOf(name));
      expect(row.getByRole('cell', { name: medal })).toBeInTheDocument();
      expect(row.getByRole('cell', { name: best })).toBeInTheDocument();
    };
    expectCells('Ponsonby', 'Silver', '4,120');
    expectCells('Ōrākei', 'Gold', '4,800');
    expectCells('Auckland Central', 'Bronze', '2,600');
    expectCells('Epsom', 'None yet', '1,900');
    expectCells('Devonport', 'None yet', 'No score yet');
    expect(screen.getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
      'Suburb',
      'Medal',
      'Best score',
    ]);
  });

  it.each([
    ['All', ['Auckland Central', 'Devonport', 'Epsom', 'Ōrākei', 'Ponsonby'], '5 suburbs'],
    ['Not found yet', ['Devonport', 'Epsom'], '2 suburbs'],
    ['Gold', ['Ōrākei'], '1 suburb'],
    ['Silver', ['Ponsonby'], '1 suburb'],
    ['Bronze', ['Auckland Central'], '1 suburb'],
  ])('shows %s', async (choice, expected, count) => {
    const user = renderTable();

    await user.selectOptions(show(), choice);

    expect(names()).toEqual(expected);
    expect(screen.getByRole('status')).toHaveTextContent(count);
  });

  it('searches names and aliases without macrons, and says which alias it found', async () => {
    const user = renderTable();

    await user.type(search(), 'orakei');
    expect(names()).toEqual(['Ōrākei']);

    await user.clear(search());
    await user.type(search(), 'newton');
    expect(screen.getAllByRole('rowheader')).toHaveLength(1);
    expect(screen.getByRole('rowheader')).toHaveTextContent('Auckland CentralAlso: Newton');
  });

  it('searches within the medal shown, and says so when nothing is left', async () => {
    const user = renderTable();

    await user.selectOptions(show(), 'Gold');
    await user.type(search(), 'ponsonby');

    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('No suburbs match.');
  });

  it('chooses a suburb from the keyboard', async () => {
    const onChoose = vi.fn();
    const user = renderTable(onChoose);

    screen.getByRole('button', { name: 'Ponsonby' }).focus();
    await user.keyboard('{Enter}');

    expect(onChoose).toHaveBeenCalledExactlyOnceWith('Ponsonby');
  });

  it('marks the suburb that is chosen', () => {
    render(<SuburbTable suburbs={SUBURBS} chosen="Epsom" onChoose={vi.fn()} />);
    expect(screen.getByRole('button', { pressed: true })).toHaveTextContent('Epsom');
  });

  it('says so while no suburb can be played', () => {
    renderTable(vi.fn(), [suburb('Rakino Island', null, { playable: false })]);
    expect(screen.getByText('No suburb can be played yet.')).toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
  });
});
