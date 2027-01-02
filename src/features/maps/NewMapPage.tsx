import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { config, mayFillPool } from '../../app/config';
import type { OnlineApi } from '../../lib/onlineTypes';
import { GameError } from '../../lib/types';
import { RequireOnline } from '../../online/RequireOnline';
import { Alert, Button, Card } from '../../ui';
import {
  findTextProblem,
  mapErrorText,
  refusedTextProblem,
  tidyText,
  type MapText,
  type TextProblem,
} from './mapText';
import { MapTextFields } from './MapTextFields';
import { NoRealChecks } from './NoRealChecks';

function failureText(error: unknown): string {
  if (error instanceof GameError && error.code === 'rate_limited') {
    return (
      'You can make 10 new maps in a day and 20 in all. ' +
      'Try again tomorrow, or delete one you no longer want.'
    );
  }
  return mapErrorText(error);
}

function NewMapForm({ api }: { api: OnlineApi }) {
  const navigate = useNavigate();
  const inFlight = useRef(false);
  const [text, setText] = useState<MapText>({ name: '', description: '' });
  const [making, setMaking] = useState(false);
  const [textProblem, setTextProblem] = useState<TextProblem | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  // A map that is made after the player has gone from the page is not opened. It is under Yours.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function create(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current) return;
    const sent = { name: tidyText(text.name), description: tidyText(text.description) };
    const found = findTextProblem(sent);
    setTextProblem(found);
    setFailure(null);
    if (found) return;

    inFlight.current = true;
    setMaking(true);
    try {
      const { slug } = await api.createMap(sent.name, sent.description);
      // Going back from the editor is to the maps, not to this form.
      if (mounted.current) await navigate(`/maps/${slug}/edit`, { replace: true });
    } catch (error) {
      inFlight.current = false;
      setMaking(false);
      if (error instanceof GameError && error.code === 'invalid_name') {
        setTextProblem(refusedTextProblem(sent, null));
      } else {
        setFailure(failureText(error));
      }
    }
  }

  return (
    <Card className="max-w-xl">
      <form noValidate onSubmit={(event) => void create(event)}>
        <MapTextFields
          text={text}
          problem={textProblem}
          onChange={(now) => {
            setText(now);
            setTextProblem(null);
          }}
        />
        <Button type="submit" size="lg" className="mt-6 w-full sm:w-auto" busy={making}>
          {making ? 'Creating…' : 'Create map'}
        </Button>
        {failure && <Alert className="mt-4">{failure}</Alert>}
      </form>
    </Card>
  );
}

export function NewMapPage() {
  // A map made where its places can't be checked could be neither edited nor deleted.
  const mayFill = mayFillPool(config);

  return (
    <div className="shell pt-8 pb-16 sm:pt-12">
      <h1>New map</h1>
      {mayFill && (
        <p className="mt-3 max-w-[46ch] text-lg text-ink-muted">
          Give your map a name, then pick its places. Nobody else sees it until you publish it.
        </p>
      )}
      <div className={mayFill ? 'mt-8' : 'mt-3'}>
        <RequireOnline phase4>
          {(api) => (mayFill ? <NewMapForm api={api} /> : <NoRealChecks />)}
        </RequireOnline>
      </div>
    </div>
  );
}
