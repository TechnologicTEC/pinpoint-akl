import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import type { MapText, TextProblem } from './mapText';
import { MapTextFields } from './MapTextFields';

function Form({ problem = null }: { problem?: TextProblem | null }) {
  const [text, setText] = useState<MapText>({ name: '', description: '' });
  return (
    <>
      <MapTextFields text={text} problem={problem} onChange={setText} />
      <output>{JSON.stringify(text)}</output>
    </>
  );
}

describe('MapTextFields', () => {
  it('says what a name and a description may be before anything is sent', () => {
    render(<Form />);

    expect(screen.getByLabelText('Name')).toHaveAccessibleDescription(/3 to 40/);
    expect(screen.getByLabelText('Description')).toHaveAccessibleDescription(/140/);
  });

  it('takes both, and a line break in the description as a space', async () => {
    render(<Form />);
    const user = userEvent.setup();

    await user.type(screen.getByLabelText('Name'), 'Bays');
    await user.type(screen.getByLabelText('Description'), 'By{Enter}the sea');

    expect(screen.getByText('{"name":"Bays","description":"By the sea"}')).toBeInTheDocument();
  });

  it.each([
    ['name', 'Name', 'Description'],
    ['description', 'Description', 'Name'],
  ] as const)('puts a problem with the %s under it, and the focus in it', (field, label, other) => {
    render(<Form problem={{ field, text: 'Not that.' }} />);

    expect(screen.getByRole('alert')).toHaveTextContent('Not that.');
    expect(screen.getByLabelText(label)).toBeInvalid();
    expect(screen.getByLabelText(label)).toHaveAccessibleDescription(/Not that\./);
    expect(screen.getByLabelText(label)).toHaveFocus();
    expect(screen.getByLabelText(other)).toBeValid();
  });
});
