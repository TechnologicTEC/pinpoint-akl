import { lazy, Suspense } from 'react';
import { config } from '../app/config';
import type { PanoViewProps } from '../lib/types';
import { MockPano } from './MockPano';

// eslint-disable-next-line react-refresh/only-export-components -- this is the module's front door
export { createVerifier } from './verify';

// Loaded on demand so a build without a Google key never fetches the Google loader.
const GooglePano = lazy(() =>
  import('./GooglePano').then((module) => ({ default: module.GooglePano })),
);

export function PanoView(props: PanoViewProps) {
  if (config.mapsProvider !== 'google') return <MockPano {...props} />;
  return (
    <Suspense fallback={<div className="absolute inset-0 bg-page" />}>
      <GooglePano {...props} />
    </Suspense>
  );
}
