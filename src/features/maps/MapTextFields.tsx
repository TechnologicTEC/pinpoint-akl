import { useEffect, useId, useRef } from 'react';
import { Alert } from '../../ui';
import { DESCRIPTION_LENGTH, NAME_LENGTH, type MapText, type TextProblem } from './mapText';

const FIELD =
  'mt-2 min-h-11 w-full rounded-control border border-line-strong bg-sunken px-3 text-ink ' +
  'aria-invalid:border-danger';

type MapTextFieldsProps = {
  text: MapText;
  /** Shown under the field it is about, which takes the focus. */
  problem: TextProblem | null;
  onChange: (text: MapText) => void;
};

/** A map's name and description. */
export function MapTextFields({ text, problem, onChange }: MapTextFieldsProps) {
  const id = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const descriptionRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (problem) (problem.field === 'name' ? nameRef : descriptionRef).current?.focus();
  }, [problem]);

  const describe = (field: keyof MapText) => ({
    id: `${id}-${field}`,
    'aria-invalid': problem?.field === field,
    'aria-describedby': `${id}-${field}-hint ${id}-${field}-problem`,
  });
  const alertFor = (field: keyof MapText) =>
    problem?.field === field && (
      <Alert className="mt-3">
        <p id={`${id}-${field}-problem`}>{problem.text}</p>
      </Alert>
    );

  return (
    <>
      <label htmlFor={`${id}-name`} className="block font-extrabold">
        Name
      </label>
      <input
        {...describe('name')}
        ref={nameRef}
        data-testid="map-name"
        type="text"
        autoComplete="off"
        value={text.name}
        onChange={(event) => onChange({ ...text, name: event.target.value })}
        className={FIELD}
      />
      <p id={`${id}-name-hint`} className="mt-1 text-sm text-ink-muted">
        {NAME_LENGTH.min} to {NAME_LENGTH.max} letters, numbers, spaces and simple punctuation.
      </p>
      {alertFor('name')}

      <label htmlFor={`${id}-description`} className="mt-5 block font-extrabold">
        Description
      </label>
      <textarea
        {...describe('description')}
        ref={descriptionRef}
        data-testid="map-description"
        rows={3}
        value={text.description}
        onChange={(event) =>
          onChange({ ...text, description: event.target.value.replace(/[\r\n]+/g, ' ') })
        }
        className={`${FIELD} block py-2`}
      />
      <p id={`${id}-description-hint`} className="mt-1 text-sm text-ink-muted">
        If you want one: up to {DESCRIPTION_LENGTH} characters, with no web address.
      </p>
      {alertFor('description')}
    </>
  );
}
