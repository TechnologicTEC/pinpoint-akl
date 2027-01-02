import { lazy, Suspense } from 'react';
import { config } from '../app/config';
import type { EditorMapProps, GuessMapProps, ResultMapProps } from '../lib/types';
import { MockEditorMap, MockGuessMap, MockResultMap } from './MockMap';

// Loaded on demand so a build without a Google key never fetches the Google loader.
const GoogleGuessMap = lazy(() =>
  import('./GoogleMap').then((module) => ({ default: module.GoogleGuessMap })),
);
const GoogleResultMap = lazy(() =>
  import('./GoogleMap').then((module) => ({ default: module.GoogleResultMap })),
);

const GoogleEditorMap = lazy(() =>
  import('./GoogleMap').then((module) => ({ default: module.GoogleEditorMap })),
);

const loading = <div className="absolute inset-0 bg-surface" />;

export function GuessMap(props: GuessMapProps) {
  if (config.mapsProvider !== 'google') return <MockGuessMap {...props} />;
  return (
    <Suspense fallback={loading}>
      <GoogleGuessMap {...props} />
    </Suspense>
  );
}

export function ResultMap(props: ResultMapProps) {
  if (config.mapsProvider !== 'google') return <MockResultMap {...props} />;
  return (
    <Suspense fallback={loading}>
      <GoogleResultMap {...props} />
    </Suspense>
  );
}

export function EditorMap(props: EditorMapProps) {
  if (config.mapsProvider !== 'google') return <MockEditorMap {...props} />;
  return (
    <Suspense fallback={loading}>
      <GoogleEditorMap {...props} />
    </Suspense>
  );
}
