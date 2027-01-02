import { useEffect, useId, useRef, useState, type Ref } from 'react';
import { Link, useNavigate } from 'react-router';
import type { CommunityMap, OnlineApi } from '../../lib/onlineTypes';
import { MODE_LIMITS } from '../../lib/partyTypes';
import { DEFAULT_SETTINGS, GameError } from '../../lib/types';
import { useParty } from '../../party/context';
import { Alert, Button, Card, CopyLinkField, MapLocator } from '../../ui';
import { makerLine } from '../play/useMaps';
import { likeCount, mapErrorText, mapLink, placeCount, playedBy } from './mapText';

// Looks as the secondary Button does.
const LINK_BUTTON =
  'inline-flex min-h-11 items-center justify-center rounded-control border border-line-strong ' +
  'bg-surface-raised px-5 font-bold text-ink no-underline transition-colors duration-150 hover:bg-line';

function partyProblem(error: unknown): string {
  // A day's worth of parties has run out, not a moment's patience.
  if (error instanceof GameError && error.code === 'rate_limited') {
    return 'That’s enough parties for today. Try again tomorrow.';
  }
  return mapErrorText(error);
}

type CommunityMapCardProps = {
  api: OnlineApi;
  map: CommunityMap;
  /** So that the focus can be moved to the card. */
  ref?: Ref<HTMLLIElement>;
};

/** One community map in a list, with what the player can do with it. */
export function CommunityMapCard({ api, map, ref }: CommunityMapCardProps) {
  const { slug, name, description, isMine, online, published } = map;
  const party = useParty();
  const navigate = useNavigate();
  const nameId = useId();
  const inFlight = useRef(false);
  const [doing, setDoing] = useState<'party' | 'like' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [{ likes, liked }, setLikes] = useState({ likes: map.likes, liked: map.liked });
  const [copied, setCopied] = useState<'copied' | 'refused' | null>(null);

  // A party that is made after the player has gone from the page is not opened.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function run(
    what: 'party' | 'like',
    task: () => Promise<void>,
    explain: (error: unknown) => string,
  ) {
    if (inFlight.current) return;
    inFlight.current = true;
    setDoing(what);
    setProblem(null);
    try {
      await task();
    } catch (error) {
      setProblem(explain(error));
    }
    inFlight.current = false;
    setDoing(null);
  }

  const startParty = () =>
    run(
      'party',
      async () => {
        const { lobby } = await party.createLobby('classic', slug, {
          ...DEFAULT_SETTINGS,
          timeLimitS: MODE_LIMITS.classic.defaultLimitS,
        });
        if (mounted.current) await navigate(`/party/${lobby.code}`);
      },
      partyProblem,
    );

  const toggleLike = () =>
    run('like', async () => setLikes(await api.likeMap(slug, !liked)), mapErrorText);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(mapLink(slug));
      setCopied('copied');
    } catch {
      setCopied('refused');
    }
  }

  return (
    <li
      ref={ref}
      tabIndex={-1}
      aria-labelledby={nameId}
      data-testid="map-card"
      className="rounded-card"
    >
      <Card className="flex h-full flex-col">
        <div className="flex items-start gap-4">
          <MapLocator bounds={map.bounds} className="w-[4.5rem]" />
          <div className="min-w-0 flex-1">
            <h2 id={nameId} className="text-lg leading-tight wrap-anywhere">
              {name}
            </h2>
            <p className="mt-1 text-sm font-bold wrap-anywhere">{makerLine(map)}</p>
            {!published && (
              <p className="mt-2 inline-block rounded-full border border-line-strong px-3 text-sm font-bold">
                Draft
              </p>
            )}
            {description && (
              <p className="mt-1.5 text-sm text-ink-muted wrap-anywhere">{description}</p>
            )}
          </div>
        </div>

        <ul role="list" className="mt-4 flex flex-wrap gap-x-4 text-sm font-bold">
          <li>{placeCount(map.locationCount)}</li>
          {published && (
            <>
              <li>{playedBy(map.plays)}</li>
              <li>{likeCount(likes)}</li>
            </>
          )}
        </ul>
        {published && !online && (
          <p className="mt-2 text-sm text-ink-muted">
            Nobody can play it for now: it has fewer than five working places.
          </p>
        )}

        {/* The buttons of the cards in a row line up, whatever the cards say above them. */}
        <div className="mt-auto flex flex-wrap gap-2 pt-4">
          {online && (
            <>
              <Link to={`/play?map=${slug}`} aria-label={`Play ${name}`} className={LINK_BUTTON}>
                Play
              </Link>
              <Button
                variant="secondary"
                aria-label={`Play in a party on ${name}`}
                busy={doing === 'party'}
                onClick={() => void startParty()}
              >
                Play in a party
              </Button>
            </>
          )}
          {!isMine && (
            <Button
              variant="secondary"
              data-testid="map-like"
              aria-label={`Like ${name}`}
              aria-pressed={liked}
              busy={doing === 'like'}
              onClick={() => void toggleLike()}
              className="aria-pressed:border-selected aria-pressed:bg-surface-selected"
            >
              {doing !== 'like' && <Heart filled={liked} />}
              Like
            </Button>
          )}
          {online && (
            <Button
              variant="secondary"
              aria-label={`Copy link to ${name}`}
              onClick={() => void copyLink()}
            >
              Copy link
            </Button>
          )}
          {isMine && (
            <Link to={`/maps/${slug}/edit`} aria-label={`Edit ${name}`} className={LINK_BUTTON}>
              Edit
            </Link>
          )}
        </div>

        {online && (
          // Always here, so that what appears in it is read out.
          <p role="status" className="mt-2 text-sm text-ink-muted empty:mt-0">
            {copied === 'copied' && 'Link copied.'}
          </p>
        )}
        {copied === 'refused' && (
          <CopyLinkField label="Map link" link={mapLink(slug)} buttonText="Copy link" />
        )}
        {problem && <Alert className="mt-3">{problem}</Alert>}
      </Card>
    </li>
  );
}

/** Filled in when the map is liked, so that the toggle does not rest on colour. */
function Heart({ filled }: { filled: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="size-5 shrink-0">
      <path
        d="M10 17C4 12.8 2 9.9 2 7a4 4 0 0 1 8-1.4A4 4 0 0 1 18 7c0 2.9-2 5.8-8 10z"
        fill={filled ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  );
}
