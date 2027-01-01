import { useId } from 'react';

const HORIZON = 210;

/**
 * The view across the Waitematā at dusk: Rangitoto on the horizon, Devonport's
 * two cones to the left, and a pin landing in the harbour. Decorative.
 *
 * The sky is transparent at the top so it melts into the page above, and the
 * water is the `sunken` colour so it runs on into the section below.
 */
export function HarbourScene() {
  const id = useId();
  const glow = `${id}-glow`;
  const reflection = `${id}-reflection`;

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 1600 340"
      preserveAspectRatio="xMidYMax slice"
      className="block h-52 w-full sm:h-64 lg:h-80 min-[1600px]:h-[21.25vw]"
    >
      <defs>
        <linearGradient id={glow} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--color-tide-300)', stopOpacity: 0 }} />
          <stop offset="0.55" style={{ stopColor: 'var(--color-tide-300)', stopOpacity: 0.12 }} />
          <stop offset="1" style={{ stopColor: 'var(--color-afterglow)', stopOpacity: 0.8 }} />
        </linearGradient>
        <linearGradient id={reflection} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--color-afterglow)', stopOpacity: 0.16 }} />
          <stop offset="1" style={{ stopColor: 'var(--color-afterglow)', stopOpacity: 0 }} />
        </linearGradient>
      </defs>

      <rect width="1600" height={HORIZON} fill={`url(#${glow})`} />

      {/* Far shore: Rangitoto, with Motutapu running low to the right. */}
      <g className="fill-harbour-700">
        <path d="M450 210C560 205 650 186 722 164C738 159 748 152 760 152C768 152 772 155 778 152C784 148 790 139 800 139C810 139 816 148 822 152C828 155 832 152 840 152C852 152 862 159 878 164C950 186 1040 205 1150 210Z" />
        <path d="M1090 210c60-7 160-10 310-9 100 1 160 3 200 2v7z" />
      </g>

      {/* Near shore: Takarunga and Maungauika at Devonport, and Motukorea. */}
      <g className="fill-harbour-800">
        <path d="M0 210v-14c60-2 110-4 150-10 25-6 40-20 60-22 20 2 35 18 60 24 25 2 40-10 60-16 15-2 32 0 45 12 9 10 17 20 23 26z" />
        <path d="M1215 210c35-2 60-20 85-22 25 2 50 20 90 22z" />
      </g>

      <rect y={HORIZON} width="1600" height={340 - HORIZON} className="fill-sunken" />
      <rect y={HORIZON} width="1600" height="48" fill={`url(#${reflection})`} />

      {/* Last light on the water. */}
      <path
        d="M620 232h90M740 226h140M1010 236h70M560 252h60M700 264h110M1080 256h50M1150 240h60M380 244h70M300 268h50M1240 262h80M1420 236h90M120 240h60"
        className="stroke-sand-100/25"
        strokeWidth="2"
        strokeLinecap="round"
      />

      {/* The pin, where it lands. */}
      <g
        className="animate-ripple fill-none stroke-selected [transform-box:fill-box] origin-center"
        strokeLinecap="round"
      >
        <ellipse cx="930" cy="262" rx="44" ry="9" strokeWidth="3" opacity="0.9" />
        <ellipse cx="930" cy="262" rx="86" ry="18" strokeWidth="2.5" opacity="0.55" />
        <ellipse cx="930" cy="262" rx="130" ry="27" strokeWidth="2" opacity="0.3" />
      </g>
      <path
        d="M912 281h36M918 293h24M923 304h14"
        className="stroke-accent/50"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <g className="animate-pin-drop">
        <g transform="translate(874 140) scale(4)">
          <path
            d="M14 30.5C14 30.5 5 19.8 5 11.5a9 9 0 0118 0c0 8.3-9 19-9 19z"
            className="fill-accent"
          />
          <circle cx="14" cy="11.5" r="3.4" className="fill-on-accent" />
        </g>
      </g>
    </svg>
  );
}
