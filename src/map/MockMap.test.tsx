import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { GuessMapProps, ResultMapProps } from '../lib/types';
import { GuessMap, ResultMap } from './index';
import { MockGuessMap, MockResultMap } from './MockMap';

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
