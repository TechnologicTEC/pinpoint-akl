import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { EditorMapProps, GuessMapProps, MapPlace, ResultMapProps } from '../lib/types';
import { EditorMap, GuessMap, ResultMap } from './index';
import { MockEditorMap, MockGuessMap, MockResultMap } from './MockMap';

vi.mock('../app/config', () => ({ config: { mapsProvider: 'mock', googleMapsApiKey: null } }));

const bounds = { south: -37, west: 174, north: -36, east: 175 };
const centre = { lat: -36.5, lng: 174.5 };

function renderGuessMap(overrides: Partial<GuessMapProps> = {}, left = 0, top = 0) {
  const onGuessChange = vi.fn<GuessMapProps['onGuessChange']>();
  const view = render(
    <MockGuessMap bounds={bounds} guess={null} onGuessChange={onGuessChange} {...overrides} />,
  );
  const map = screen.getByTestId('mock-map');
  // jsdom lays nothing out, so the map is given a 200 × 100 box.
  vi.spyOn(map, 'getBoundingClientRect').mockReturnValue({
    x: left,
    y: top,
    left,
    top,
    width: 200,
    height: 100,
    right: left + 200,
    bottom: top + 100,
    toJSON: () => ({}),
  });
  return { map, onGuessChange, ...view };
}

function lastGuess(onGuessChange: ReturnType<typeof vi.fn<GuessMapProps['onGuessChange']>>) {
  const guess = onGuessChange.mock.lastCall?.[0];
  if (!guess) throw new Error('onGuessChange was not called');
  return guess;
}

describe('MockGuessMap', () => {
  it('turns a click into a position inside the bounds', () => {
    const { map, onGuessChange } = renderGuessMap();
    fireEvent.click(map, { clientX: 100, clientY: 50 });
    expect(onGuessChange).toHaveBeenCalledTimes(1);
    expect(onGuessChange).toHaveBeenCalledWith({ lat: -36.5, lng: 174.5 });
  });

  it('measures a click from its own top-left corner, wherever it sits on the page', () => {
    const { map, onGuessChange } = renderGuessMap({}, 40, 300);
    fireEvent.click(map, { clientX: 40, clientY: 300 });
    expect(onGuessChange).toHaveBeenLastCalledWith({ lat: -36, lng: 174 });
    fireEvent.click(map, { clientX: 240, clientY: 400 });
    expect(onGuessChange).toHaveBeenLastCalledWith({ lat: -37, lng: 175 });
  });

  it('counts a click on a map with no size as the centre', () => {
    const onGuessChange = vi.fn();
    render(<MockGuessMap bounds={bounds} guess={null} onGuessChange={onGuessChange} />);
    fireEvent.click(screen.getByTestId('mock-map'), { clientX: 7, clientY: 3 });
    expect(onGuessChange).toHaveBeenCalledWith(centre);
  });

  it('ignores clicks when disabled', () => {
    const { map, onGuessChange } = renderGuessMap({ disabled: true });
    fireEvent.click(map, { clientX: 100, clientY: 50 });
    expect(onGuessChange).not.toHaveBeenCalled();
  });

  it('shows no pin before a guess', () => {
    renderGuessMap();
    expect(screen.queryByTestId('guess-pin')).not.toBeInTheDocument();
  });

  it('shows the pin at the guess', () => {
    renderGuessMap({ guess: { lat: -36.25, lng: 174.75 } });
    const pin = screen.getByTestId('guess-pin');
    expect(pin).toHaveStyle({ left: '75%', top: '25%' });
  });

  it('moves the pin when the guess changes', () => {
    const { rerender, onGuessChange } = renderGuessMap({ guess: centre });
    rerender(
      <MockGuessMap
        bounds={bounds}
        guess={{ lat: -36.9, lng: 174.1 }}
        onGuessChange={onGuessChange}
      />,
    );
    expect(screen.getAllByTestId('guess-pin')).toHaveLength(1);
    const pin = screen.getByTestId('guess-pin');
    expect(parseFloat(pin.style.left)).toBeCloseTo(10);
    expect(parseFloat(pin.style.top)).toBeCloseTo(90);
  });

  it('can be reached with Tab, and the first arrow key starts from the centre', () => {
    const { map, onGuessChange } = renderGuessMap();
    expect(map).toHaveAttribute('tabindex', '0');
    fireEvent.keyDown(map, { key: 'ArrowRight' });
    const guess = lastGuess(onGuessChange);
    expect(guess.lat).toBeCloseTo(-36.5);
    expect(guess.lng).toBeGreaterThan(174.5);
  });

  it('nudges the pin with the arrow keys', () => {
    const { map, onGuessChange } = renderGuessMap({ guess: centre });
    fireEvent.keyDown(map, { key: 'ArrowUp' });
    expect(lastGuess(onGuessChange).lat).toBeGreaterThan(centre.lat);
    expect(lastGuess(onGuessChange).lng).toBeCloseTo(centre.lng);
    fireEvent.keyDown(map, { key: 'ArrowDown' });
    expect(lastGuess(onGuessChange).lat).toBeLessThan(centre.lat);
    fireEvent.keyDown(map, { key: 'ArrowLeft' });
    expect(lastGuess(onGuessChange).lng).toBeLessThan(centre.lng);
    expect(lastGuess(onGuessChange).lat).toBeCloseTo(centre.lat);
  });

  it('keeps a nudged pin inside the bounds', () => {
    const { map, onGuessChange } = renderGuessMap({ guess: { lat: -36, lng: 175 } });
    fireEvent.keyDown(map, { key: 'ArrowUp' });
    expect(lastGuess(onGuessChange)).toEqual({ lat: -36, lng: 175 });
    fireEvent.keyDown(map, { key: 'ArrowRight' });
    expect(lastGuess(onGuessChange)).toEqual({ lat: -36, lng: 175 });
  });

  it('leaves other keys alone, so Space and Enter stay free for the screen', () => {
    const { map, onGuessChange } = renderGuessMap({ guess: centre });
    for (const key of [' ', 'Enter', 'a']) {
      expect(fireEvent.keyDown(map, { key })).toBe(true); // not prevented
    }
    expect(onGuessChange).not.toHaveBeenCalled();
  });

  it('ignores the arrow keys when disabled', () => {
    const { map, onGuessChange } = renderGuessMap({ guess: centre, disabled: true });
    fireEvent.keyDown(map, { key: 'ArrowUp' });
    expect(onGuessChange).not.toHaveBeenCalled();
  });
});

describe('MockResultMap', () => {
  const rounds: ResultMapProps['rounds'] = [
    { actual: { lat: -36.25, lng: 174.25 }, guess: { lat: -36.75, lng: 174.75 } },
    { actual: centre, guess: null, label: '2' },
    { actual: { lat: -36.1, lng: 174.9 }, guess: centre, label: '3', color: '#2b7a78' },
  ];

  it('renders one element per round', () => {
    render(<MockResultMap bounds={bounds} rounds={rounds} />);
    expect(screen.getByTestId('mock-result-map')).toBeInTheDocument();
    expect(screen.getAllByTestId('result-round')).toHaveLength(3);
  });

  it('draws the answer, the guess and a line between them', () => {
    render(<MockResultMap bounds={bounds} rounds={rounds} />);
    const round = within(screen.getAllByTestId('result-round')[0]);
    expect(round.getByTestId('result-answer')).toHaveStyle({ left: '25%', top: '25%' });
    expect(round.getByTestId('result-guess')).toHaveStyle({ left: '75%', top: '75%' });
    const line = round.getByTestId('result-line');
    expect(line).toHaveAttribute('x1', '75');
    expect(line).toHaveAttribute('y1', '75');
    expect(line).toHaveAttribute('x2', '25');
    expect(line).toHaveAttribute('y2', '25');
  });

  it('draws only the answer for a round with no guess', () => {
    render(<MockResultMap bounds={bounds} rounds={rounds} />);
    const round = within(screen.getAllByTestId('result-round')[1]);
    expect(round.getByTestId('result-answer')).toHaveTextContent('2');
    expect(round.queryByTestId('result-guess')).not.toBeInTheDocument();
    expect(round.queryByTestId('result-line')).not.toBeInTheDocument();
  });

  it("uses the round's label and colour", () => {
    render(<MockResultMap bounds={bounds} rounds={rounds} />);
    const round = within(screen.getAllByTestId('result-round')[2]);
    expect(round.getByTestId('result-guess')).toHaveTextContent('3');
    expect(round.getByTestId('result-guess').querySelector('path')).toHaveAttribute(
      'fill',
      '#2b7a78',
    );
    expect(round.getByTestId('result-line')).toHaveAttribute('stroke', '#2b7a78');
  });

  it('keeps a point outside the bounds on the edge of the map', () => {
    render(
      <MockResultMap
        bounds={bounds}
        rounds={[{ actual: centre, guess: { lat: -35, lng: 176 } }]}
      />,
    );
    expect(screen.getByTestId('result-guess')).toHaveStyle({ left: '100%', top: '0%' });
  });

  it('draws one shape per area, under the markers', () => {
    const square = [
      { lat: -36.25, lng: 174.25 },
      { lat: -36.25, lng: 174.5 },
      { lat: -36.5, lng: 174.5 },
    ];
    const hole = square.map(({ lat, lng }) => ({ lat: lat - 0.01, lng: lng + 0.01 }));
    render(
      <MockResultMap
        bounds={bounds}
        rounds={rounds}
        areas={[{ paths: [square, hole] }, { paths: [square], color: '#2b7a78' }]}
      />,
    );

    const shapes = screen.getAllByTestId('map-area');
    expect(shapes).toHaveLength(2);
    expect(shapes[0].getAttribute('d')?.match(/M/g)).toHaveLength(2); // the outline and its hole
    expect(shapes[0]).toHaveAttribute('fill-rule', 'evenodd');
    expect(shapes[1]).toHaveAttribute('d', 'M25 25L50 25L50 50Z');
    expect(shapes[1]).toHaveAttribute('fill', '#2b7a78');
    expect(shapes[1]).toHaveAttribute('stroke', '#2b7a78');
    const following = shapes[1].compareDocumentPosition(screen.getAllByTestId('result-round')[0]);
    expect(following & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('draws no area unless it is given one', () => {
    render(<MockResultMap bounds={bounds} rounds={rounds} />);
    expect(screen.queryByTestId('map-area')).not.toBeInTheDocument();
  });

  it('renders no rounds for an empty list', () => {
    render(<MockResultMap bounds={bounds} rounds={[]} />);
    expect(screen.queryByTestId('result-round')).not.toBeInTheDocument();
  });
});

describe('the map selectors without a Google key', () => {
  it('show the mock guess map', () => {
    const onGuessChange = vi.fn();
    render(<GuessMap bounds={bounds} guess={centre} onGuessChange={onGuessChange} />);
    expect(screen.getByTestId('mock-map')).toBeInTheDocument();
    expect(screen.getByTestId('guess-pin')).toBeInTheDocument();
  });

  it('show the mock result map', () => {
    render(<ResultMap bounds={bounds} rounds={[{ actual: centre, guess: null }]} />);
    expect(screen.getByTestId('mock-result-map')).toBeInTheDocument();
    expect(screen.getAllByTestId('result-round')).toHaveLength(1);
  });
});

describe('MockEditorMap', () => {
  const place = (id: number, overrides: Partial<MapPlace> = {}): MapPlace => ({
    id,
    lat: -36.25,
    lng: 174.25,
    suburbName: null,
    stale: false,
    ...overrides,
  });

  function editorProps(overrides: Partial<EditorMapProps> = {}): EditorMapProps {
    return {
      bounds,
      places: [],
      draft: null,
      selectedId: null,
      onPick: vi.fn(),
      onSelect: vi.fn(),
      ...overrides,
    };
  }

  function renderEditorMap(overrides: Partial<EditorMapProps> = {}) {
    const props = editorProps(overrides);
    const view = render(<MockEditorMap {...props} />);
    const map = screen.getByTestId('mock-editor-map');
    vi.spyOn(map, 'getBoundingClientRect').mockReturnValue(new DOMRect(40, 300, 200, 100));
    return { props, map, ...view };
  }

  const button = () => screen.getByRole('button', { name: 'Put a place at the centre' });
  const crosshair = () => screen.queryByTestId('map-crosshair');

  it('picks the clicked position', () => {
    const { map, props } = renderEditorMap();
    fireEvent.click(map, { clientX: 90, clientY: 375 });
    expect(props.onPick).toHaveBeenCalledWith({ lat: -36.75, lng: 174.25 });
  });

  it('shows each place where it is', () => {
    renderEditorMap({ places: [place(1), place(2, { lat: -36.75, lng: 174.5 })] });
    const [first, second] = screen.getAllByTestId('editor-place');
    expect(first).toHaveStyle({ left: '25%', top: '25%' });
    expect(second).toHaveStyle({ left: '50%', top: '75%' });
  });

  it('rings a stale place in the danger colour and marks it "!"', () => {
    renderEditorMap({ places: [place(1), place(2, { stale: true })] });
    const [fresh, stale] = screen.getAllByTestId('editor-place');
    expect(stale).toHaveTextContent('!');
    expect(stale.querySelector('circle')).toHaveClass('stroke-danger');
    expect(fresh).not.toHaveTextContent('!');
    expect(fresh.querySelector('circle')).not.toHaveClass('stroke-danger');
  });

  it('draws the selected place larger', () => {
    renderEditorMap({ places: [place(1), place(2)], selectedId: 2 });
    const [other, selected] = screen.getAllByTestId('editor-place');
    expect(selected).toHaveClass('size-[30px]');
    expect(other).toHaveClass('size-5');
  });

  it('shows the draft as a pin', () => {
    const { props, rerender } = renderEditorMap();
    expect(screen.queryByTestId('editor-draft')).not.toBeInTheDocument();
    rerender(<MockEditorMap {...props} draft={{ lat: -36.25, lng: 174.75 }} />);
    expect(screen.getByTestId('editor-draft')).toHaveStyle({ left: '75%', top: '25%' });
  });

  it('selects a clicked place without picking a spot', () => {
    const { props } = renderEditorMap({ places: [place(7), place(8)] });
    fireEvent.click(screen.getAllByTestId('editor-place')[1]);
    expect(props.onSelect).toHaveBeenCalledWith(8);
    expect(props.onPick).not.toHaveBeenCalled();
  });

  it('adds and removes a place without touching the others', () => {
    const places = Array.from({ length: 500 }, (_, index) => place(index + 1));
    const { props, rerender, map } = renderEditorMap({ places });
    const before = screen.getAllByTestId('editor-place');

    rerender(<MockEditorMap {...props} places={[...places, place(501)]} />);
    const after = screen.getAllByTestId('editor-place');
    expect(after).toHaveLength(501);
    expect(after.slice(0, 500).every((node, index) => node === before[index])).toBe(true);

    rerender(<MockEditorMap {...props} places={places.slice(1)} />);
    const fewer = screen.getAllByTestId('editor-place');
    expect(fewer).toHaveLength(499);
    expect(fewer.every((node, index) => node === before[index + 1])).toBe(true);
    expect(screen.getByTestId('mock-editor-map')).toBe(map);
  });

  it('keeps one map through a change of every prop', () => {
    const { rerender, map } = renderEditorMap();
    rerender(
      <MockEditorMap
        {...editorProps({ places: [place(1)], selectedId: 1, disabled: true })}
        bounds={{ ...bounds, east: 176 }}
        draft={centre}
      />,
    );
    expect(screen.getByTestId('mock-editor-map')).toBe(map);
    // The view follows the new bounds.
    expect(screen.getByTestId('editor-place')).toHaveStyle({ left: '12.5%' });
  });

  it('moves the crosshair with the arrow keys and picks with Enter', async () => {
    const user = userEvent.setup();
    const { map, props } = renderEditorMap();
    await user.tab();
    await user.tab();
    expect(map).toHaveFocus();
    expect(crosshair()).toHaveStyle({ left: '50%', top: '50%' });

    await user.keyboard('{ArrowRight}{ArrowRight}{ArrowUp}');
    expect(parseFloat(crosshair()!.style.left)).toBeCloseTo(60);
    expect(parseFloat(crosshair()!.style.top)).toBeCloseTo(45);
    expect(props.onPick).not.toHaveBeenCalled();

    await user.keyboard('{Enter}');
    expect(props.onPick).toHaveBeenCalledTimes(1);
    const [picked] = vi.mocked(props.onPick).mock.calls[0];
    expect(picked.lat).toBeCloseTo(-36.45);
    expect(picked.lng).toBeCloseTo(174.6);
  });

  it('keeps the crosshair on the map and the page still', () => {
    const { map, props } = renderEditorMap();
    for (let press = 0; press < 15; press += 1) {
      expect(fireEvent.keyDown(map, { key: 'ArrowLeft' })).toBe(false); // prevented
    }
    fireEvent.keyDown(map, { key: 'Enter' });
    expect(props.onPick).toHaveBeenCalledWith({ lat: -36.5, lng: 174 });
    expect(fireEvent.keyDown(map, { key: ' ' })).toBe(true);
  });

  it('picks the same point from the button, which comes first in the tab order', async () => {
    const user = userEvent.setup();
    const { props } = renderEditorMap();
    await user.tab();
    expect(button()).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(props.onPick).toHaveBeenCalledTimes(1);
    expect(props.onPick).toHaveBeenCalledWith(centre);

    await user.tab();
    await user.keyboard('{ArrowDown}');
    await user.tab({ shift: true });
    await user.keyboard(' ');
    expect(vi.mocked(props.onPick).mock.calls[1][0].lat).toBeCloseTo(-36.55);
  });

  it('shows the crosshair only while it has the keyboard focus', async () => {
    const user = userEvent.setup();
    const { map } = renderEditorMap();
    expect(crosshair()).not.toBeInTheDocument();

    await user.tab();
    expect(crosshair()).toBeInTheDocument(); // on the button
    await user.tab();
    expect(crosshair()).toHaveAttribute('aria-hidden', 'true');
    expect(crosshair()).toHaveClass('pointer-events-none');
    await user.tab();
    expect(crosshair()).not.toBeInTheDocument();

    await user.click(map);
    expect(map).toHaveFocus();
    expect(crosshair()).not.toBeInTheDocument();
  });

  it('takes no input while disabled', () => {
    const { map, props } = renderEditorMap({ places: [place(1)], disabled: true });
    fireEvent.click(map, { clientX: 100, clientY: 350 });
    fireEvent.click(screen.getByTestId('editor-place'));
    fireEvent.keyDown(map, { key: 'Enter' });
    fireEvent.click(button());
    expect(props.onPick).not.toHaveBeenCalled();
    expect(props.onSelect).not.toHaveBeenCalled();
    expect(map).toHaveAttribute('aria-disabled', 'true');
    expect(button()).toHaveAttribute('aria-disabled', 'true');
  });

  it('is what the selector shows without a Google key', () => {
    render(<EditorMap {...editorProps()} />);
    expect(screen.getByTestId('mock-editor-map')).toBeInTheDocument();
  });
});
