import { useState, type FormEvent } from 'react';
import type { OnlineApi, Profile } from '../../lib/onlineTypes';
import { GameError } from '../../lib/types';
import { Alert, Button } from '../../ui';

const REFUSALS: Partial<Record<GameError['code'], string>> = {
  invalid_nickname: 'Use 3 to 20 letters, numbers and single spaces.',
  nickname_taken: 'Someone already has that name.',
};

/**
 * Changes the caller's nickname. The server alone says which names will do, so what is typed is
 * sent as it is.
 */
export function NicknameForm({
  api,
  nickname,
  onSaved,
}: {
  api: Pick<OnlineApi, 'setNickname'>;
  nickname: string;
  onSaved: (profile: Profile) => void;
}) {
  const [name, setName] = useState(nickname);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  // `wrong`: it is the name that will not do.
  const [error, setError] = useState<{ text: string; wrong: boolean } | null>(null);

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setSaved(false);
    setError(null);
    api.setNickname(name).then(
      (profile) => {
        setSaving(false);
        setSaved(true);
        setName(profile.nickname);
        onSaved(profile);
      },
      (reason: unknown) => {
        setSaving(false);
        const refusal = reason instanceof GameError ? REFUSALS[reason.code] : undefined;
        setError({
          text: refusal ?? 'Your nickname wasn’t saved. Try again.',
          wrong: refusal !== undefined,
        });
      },
    );
  };

  return (
    <form onSubmit={save} className="max-w-md">
      <label htmlFor="nickname" className="block font-extrabold">
        Nickname
      </label>
      <div className="mt-2 flex gap-3">
        <input
          id="nickname"
          data-testid="nickname-input"
          type="text"
          autoComplete="nickname"
          spellCheck={false}
          value={name}
          aria-invalid={error?.wrong ?? false}
          aria-describedby={error ? 'nickname-error' : undefined}
          onChange={(event) => {
            setName(event.target.value);
            setSaved(false);
            setError(null);
          }}
          className="min-h-11 w-full min-w-0 rounded-control border border-line-strong bg-sunken px-3 text-base text-ink aria-invalid:border-danger"
        />
        <Button type="submit" data-testid="nickname-save" busy={saving}>
          Save
        </Button>
      </div>
      {error && (
        <Alert className="mt-3">
          <p id="nickname-error">{error.text}</p>
        </Alert>
      )}
      {/* Always here, so that a screen reader hears what is put in it. */}
      <p role="status" className="mt-2 text-sm text-selected empty:mt-0">
        {saved && 'Nickname saved.'}
      </p>
    </form>
  );
}
