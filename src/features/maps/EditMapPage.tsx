import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { config, mayFillPool } from '../../app/config';
import type { OnlineApi } from '../../lib/onlineTypes';
import type { MapPlace, PanoError } from '../../lib/types';
import { EditorMap } from '../../map';
import { RequireOnline } from '../../online/RequireOnline';
import { PanoView } from '../../pano';
import { Alert, Button, Card, CopyLinkField, cx, LoadFailed } from '../../ui';
import { mapLink, publishBlocker } from './mapText';
import { MapTextFields } from './MapTextFields';
import { PlaceList } from './PlaceList';
import { EDITOR_BOUNDS, useMapDraft, type Notice } from './useMapDraft';

type Draft = ReturnType<typeof useMapDraft>;

/** What has just happened: read out as it appears, and marked when it is a problem. */
function NoticeLine({ notice, className }: { notice: Notice; className?: string }) {
  return (
    <>
      <p role="status" className={cx('empty:m-0', className)}>
        {notice?.kind === 'status' && notice.text}
      </p>
      {notice?.kind === 'problem' && <Alert className={className}>{notice.text}</Alert>}
    </>
  );
}

/** A street the player has asked to see. `asked` counts the presses, as each brings it into view. */
type Street = { place: MapPlace; asked: number };

/**
 * The page's one panorama, which Google bills for as it is made. It is made with the first street and
 * then kept: out of sight while there is no street to show.
 */
function StreetPanel({ street: { place, asked }, hidden }: { street: Street; hidden: boolean }) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [failure, setFailure] = useState<{ id: number; kind: PanoError['kind'] } | null>(null);

  useEffect(() => headingRef.current?.focus(), [asked]);

  return (
    <section
      inert={hidden}
      aria-hidden={hidden || undefined}
      // Invisible rather than unrendered: Google's panorama needs its box to keep a size.
      className={hidden ? 'invisible fixed inset-x-0 top-0 -z-10' : 'mt-6'}
    >
      <h2 ref={headingRef} tabIndex={-1} className="rounded-sm">
        {place.suburbName ? `The street at ${place.suburbName}` : 'The street outside the suburbs'}
      </h2>
      {failure?.id === place.id && (
        <Alert className="mt-3">
          {failure.kind === 'not_found'
            ? 'This street doesn’t load. Remove the place, or add one nearby.'
            : 'Street View isn’t answering. Try again later.'}
        </Alert>
      )}
      <div className="relative isolate mt-3 h-[45dvh] min-h-64 overflow-hidden rounded-card border border-line">
        <PanoView
          target={{ lat: place.lat, lng: place.lng }}
          movement="move"
          onReady={() => setFailure(null)}
          onError={(error) => setFailure({ id: place.id, kind: (error as PanoError).kind })}
        />
      </div>
    </section>
  );
}

/** Deletes the map, once the player has said so twice. */
function DeleteMap({ draft, name }: { draft: Draft; name: string }) {
  const navigate = useNavigate();
  const questionId = useId();
  const [asking, setAsking] = useState(false);
  const [refocus, setRefocus] = useState(false);

  async function confirm() {
    if (await draft.deleteMap()) await navigate('/maps?sort=mine', { replace: true });
  }

  if (!asking) {
    return (
      <Button
        variant="secondary"
        className="w-full"
        autoFocus={refocus}
        onClick={() => setAsking(true)}
      >
        Delete map
      </Button>
    );
  }
  return (
    <div role="group" aria-labelledby={questionId}>
      <p id={questionId} className="font-bold wrap-anywhere">
        Delete “{name}” for good? Games under way on it can still be finished.
      </p>
      <div className="mt-3 flex flex-wrap gap-3">
        <Button
          variant="secondary"
          autoFocus
          onClick={() => {
            setRefocus(true);
            setAsking(false);
          }}
        >
          Keep it
        </Button>
        <Button
          busy={draft.work === 'deleting'}
          onClick={(event) => {
            // This comes up near the button that asked. A double click there must only ask.
            if (event.detail <= 1) void confirm();
          }}
        >
          Delete
        </Button>
      </div>
    </div>
  );
}

function Settings({ draft }: { draft: Draft }) {
  const { map, places, text, textProblem, work, notice } = draft;
  const blockerId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);

  // A map taken off the list may be too small to publish. The button then shuts under the focus.
  const isPublished = map?.published;
  const wasPublished = useRef(isPublished);
  useEffect(() => {
    const takenOff = wasPublished.current && !isPublished;
    wasPublished.current = isPublished;
    const held = document.activeElement;
    if (takenOff && (held === document.body || held?.matches(':disabled'))) {
      headingRef.current?.focus();
    }
  }, [isPublished]);

  if (!map) return null;
  const { published } = map;
  const blocker = published ? null : publishBlocker(places);

  function save(event: FormEvent) {
    event.preventDefault();
    draft.save();
  }

  return (
    <Card as="section">
      <h2 ref={headingRef} tabIndex={-1} className="w-fit rounded-sm">
        Settings
      </h2>
      {published ? (
        <>
          <dl className="mt-4 space-y-3">
            <div>
              <dt className="text-ink-muted">Name</dt>
              <dd className="font-bold wrap-anywhere">{map.name}</dd>
            </div>
            {map.description && (
              <div>
                <dt className="text-ink-muted">Description</dt>
                <dd className="font-bold wrap-anywhere">{map.description}</dd>
              </div>
            )}
          </dl>
          <CopyLinkField label="Map link" link={mapLink(map.slug)} buttonText="Copy link" />
        </>
      ) : (
        <form noValidate onSubmit={save} className="mt-4">
          <MapTextFields text={text} problem={textProblem} onChange={draft.setText} />
          <Button
            type="submit"
            variant="secondary"
            className="mt-5 w-full"
            busy={work === 'saving'}
          >
            Save
          </Button>
        </form>
      )}

      {/* One button for both, so that it keeps the focus. */}
      <Button
        size="lg"
        variant={published ? 'secondary' : 'primary'}
        data-testid={published ? 'map-unpublish' : 'map-publish'}
        className="mt-4 w-full"
        disabled={blocker !== null}
        busy={work === 'publishing'}
        aria-describedby={blocker ? blockerId : undefined}
        onClick={published ? draft.unpublish : draft.publish}
      >
        {published ? 'Take off the list to edit' : 'Publish'}
      </Button>
      {blocker && (
        <p id={blockerId} className="mt-2 text-sm text-ink-muted">
          {blocker}
        </p>
      )}
      <NoticeLine notice={notice} className="mt-4" />

      <div className="mt-6 border-t border-line pt-6">
        <DeleteMap draft={draft} name={map.name} />
      </div>
    </Card>
  );
}

function MapEditor({ api, slug }: { api: OnlineApi; slug: string }) {
  const draft = useMapDraft(api, slug);
  const { status, map, places, selectedId, pin, placeNotice } = draft;
  const [street, setStreet] = useState<Street | null>(null);

  if (status === 'loading') {
    return (
      <p role="status" className="text-ink-muted">
        Loading the map…
      </p>
    );
  }
  if (status === 'unknown') {
    return (
      <Alert className="max-w-xl">
        <p>That map doesn’t exist, or it isn’t yours.</p>
        <Link to="/maps" className="inline-flex min-h-11 items-center font-bold">
          See the maps
        </Link>
      </Alert>
    );
  }
  if (status === 'failed' || !map) {
    return (
      <LoadFailed what="The map" onRetry={draft.reload} />
    );
  }

  const streetGone = street !== null && !places.some(({ id }) => id === street.place.id);

  return (
    <>
      <p className="mb-8 max-w-[56ch] text-lg text-ink-muted">
        {map.published
          ? 'This map is on the list, so it’s locked. Take it off the list to change it.'
          : 'Click the map to add a place where rounds can start. Places need to be at least ' +
            '30 m apart, and a map can hold 500.'}
      </p>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:gap-10">
        <div>
          <div className="relative isolate h-[50dvh] min-h-72 overflow-hidden rounded-card border border-line lg:h-[60dvh]">
            <EditorMap
              bounds={EDITOR_BOUNDS}
              places={places}
              draft={pin}
              selectedId={selectedId}
              onPick={(at) => void draft.pick(at)}
              onSelect={draft.select}
              disabled={map.published || pin !== null}
            />
          </div>
          <NoticeLine notice={placeNotice} className="mt-3" />
          {street && <StreetPanel street={street} hidden={streetGone} />}
        </div>

        <div className="flex min-w-0 flex-col gap-8">
          <PlaceList
            places={places}
            selectedId={selectedId}
            editable={!map.published}
            removing={draft.work === 'removing'}
            onSelect={draft.select}
            onRemove={draft.remove}
            onSeeStreet={(place) =>
              setStreet((had) => ({ place, asked: (had?.asked ?? 0) + 1 }))
            }
          />
          <Settings draft={draft} />
        </div>
      </div>
    </>
  );
}

/** With sample views the checks are made up, and would fill a real map with streets that are not there. */
function NoRealChecks() {
  return (
    <Alert className="max-w-xl">
      <p>
        Maps can’t be edited on sample views. This copy of the site has no Google key, so it can’t
        check real places.
      </p>
      <Link to="/maps" className="inline-flex min-h-11 items-center font-bold">
        See the maps
      </Link>
    </Alert>
  );
}

export function EditMapPage() {
  const { id = '' } = useParams();

  return (
    <div className="shell pt-8 pb-16 sm:pt-12">
      <h1>Edit map</h1>
      <div className="mt-3">
        <RequireOnline phase4>
          {(api) =>
            mayFillPool(config) ? (
              // Another map starts the editor afresh.
              <MapEditor key={id} api={api} slug={id} />
            ) : (
              <NoRealChecks />
            )
          }
        </RequireOnline>
      </div>
    </div>
  );
}
