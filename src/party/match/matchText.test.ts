import { describe, expect, it } from 'vitest';
import {
  describeMatch,
  DOWN_LOSS,
  downLossText,
  finalHeadline,
  initialOf,
  leavingOf,
  ranked,
  roundText,
} from './matchText';
import {
  guessOf,
  matchState,
  overState,
  player,
  rankedGuessing,
  rankedOver,
  rankedResult,
  rankedResults,
  resultsState,
  roundResult,
} from './testMatch';

describe('the words of a match', () => {
  it('numbers the round, out of the total when there is one', () => {
    expect(roundText(matchState({ roundNo: 2 }))).toBe('Round 2 of 5');
    expect(roundText(matchState({ roundNo: 7, totalRounds: null }))).toBe('Round 7');
  });

  it('takes the first letter of a name, macron and all', () => {
    expect(initialOf('ōtara')).toBe('Ō');
    expect(initialOf(' 9lives')).toBe('9');
    expect(initialOf('')).toBe('?');
  });

  it('ranks guesses by score, then by distance, with no guess last', () => {
    const guesses = [
      guessOf(1, 0, null),
      guessOf(2, 0, 90_000),
      guessOf(3, 5_000, 20),
      guessOf(4, 5_000, 10),
    ];
    expect(ranked(guesses).map((guess) => guess.playerId)).toEqual(['p4', 'p3', 'p2', 'p1']);
    expect(guesses[0].playerId).toBe('p1'); // the snapshot is left alone
  });

  it.each([
    ['a round begins', matchState({ roundNo: 2 }), 'Round 2. 90 seconds.'],
    [
      'a round begins without the player',
      matchState({ roundNo: 2, iAmIn: false }),
      'Round 2. 90 seconds. You’re watching this round.',
    ],
    [
      'the player has guessed',
      matchState({ myGuess: { lat: -36.85, lng: 174.76 } }),
      'Waiting for the others…',
    ],
    ['the results are in', resultsState(), 'Results: you scored 4,200 points, second of four.'],
    [
      'the results are in for one who watched',
      resultsState({
        result: roundResult({ roundNo: 3, guesses: [guessOf(2, 1, 9_000), guessOf(3, 0, null)] }),
      }),
      'Results of round 3.',
    ],
    ['the match is over', overState(), 'Match over. Kererū won'],
    [
      'the round puts players out',
      resultsState({
        mode: 'last_standing',
        result: roundResult({
          guesses: [
            { ...guessOf(1, 900, 3_000), eliminated: true },
            guessOf(2, 4_900, 120),
            { ...guessOf(3, 0, null), eliminated: true },
          ],
        }),
      }),
      'Results: you scored 900 points, second of three. You’re out. Ruru is out.',
    ],
  ])('says so when %s', (_, match, words) => {
    expect(describeMatch(match, 'p1')).toBe(words);
  });

  it.each([
    [true, 0, 3, 'You have 3 lives left.'],
    [false, 1, 2, 'You lose a life and have 2 lives left.'],
    [true, 1, 1, 'You lose a life and have 1 life left.'],
    [false, 2, 1, 'You lose 2 lives and have 1 life left.'],
    [false, 0, 1, 'You’re spared and keep your last life.'],
  ])('says what a round of Suburb Survival cost (right: %s, lives lost: %s)', (correct, livesLost, lives, words) => {
    const result = roundResult({
      roundNo: 6,
      guesses: [
        { ...guessOf(1, 900, 3_000), correct, livesLost, lifeLost: livesLost > 0 },
        { ...guessOf(2, 800, 4_000), correct: false, livesLost: 1, lifeLost: true },
      ],
    });
    const players = [player(1, { lives }), player(2, { lives: 1 })];
    const match = resultsState({ mode: 'survival', roundNo: 6, players, result });
    expect(describeMatch(match, 'p1')).toBe(
      `Results: you scored 900 points, first of two. ${words}`,
    );
  });

  it('gives equal scores the same place', () => {
    const result = roundResult({
      guesses: [guessOf(1, 800, 3_000), guessOf(2, 800, 3_001), guessOf(3, 900, 2_000)],
    });
    const words = 'Results: you scored 800 points, second of three.';
    expect(describeMatch(resultsState({ result }), 'p1')).toBe(words);
    expect(describeMatch(resultsState({ result }), 'p2')).toBe(words);
  });

  it.each([
    ['the player', overState({ winners: ['p1'] }), 'You won!'],
    ['somebody else', overState(), 'Kererū won'],
    ['two others', overState({ winners: ['p2', 'p4'] }), 'Kererū and Weka won'],
    ['the player among others', overState({ winners: ['p1', 'p4'] }), 'You won!'],
    [
      'nobody',
      overState({ status: 'abandoned', winners: null, players: [player(1), player(2)] }),
      'Nobody was guessing, so the match was called off.',
    ],
    ['the player’s team', overState({ winners: ['p1', 'p3'], winningTeam: 1 }), 'Your team won!'],
    ['the other team', overState({ winners: ['p2', 'p4'], winningTeam: 2 }), 'Team 2 won'],
    ['the player, in a ranked duel', rankedOver(), 'You won!'],
    ['both, in a ranked duel', rankedOver({ winners: ['p1', 'p2'] }), 'It’s a draw'],
    [
      'nobody, in a ranked duel that is void',
      rankedOver({
        status: 'abandoned',
        winners: null,
        ranked: rankedResult([0, 0], { voided: true }),
      }),
      'No result. Street View wasn’t available, so nobody’s rating changed.',
    ],
  ])('says who won: %s', (_, match, words) => {
    expect(finalHeadline(match, 'p1')).toBe(words);
  });

  it.each([
    ['a rise', rankedOver(), 'You won! Your rating is 1,016, up 16.'],
    [
      'a fall',
      rankedOver({ winners: ['p2'], ranked: rankedResult([-16, 16]) }),
      'Kererū won. Your rating is 984, down 16.',
    ],
    [
      'no change',
      rankedOver({ winners: ['p1', 'p2'], ranked: rankedResult([0, 0]) }),
      'It’s a draw. Your rating stays at 1,000.',
    ],
    [
      'another division',
      rankedOver({
        ranked: rankedResult(null, {
          players: [{ playerId: 'p1', rating: 1_104, change: 12, division: 'gold' }],
        }),
      }),
      'You won! Your rating is 1,104, up 12. You’re up to Gold.',
    ],
  ])('says out loud what a ranked match did to the rating: %s', (_, match, words) => {
    expect(describeMatch(match, 'p1')).toBe(`Match over. ${words}`);
  });

  it('explains a match lost because Street View failed for the player once too often', () => {
    const lost = rankedOver({
      winners: ['p2'],
      players: [player(1, { left: true, place: 2 }), player(2, { place: 1 })],
      ranked: rankedResult([-16, 16]),
    });
    expect(downLossText(lost, 'p1')).toBe(DOWN_LOSS);
    expect(describeMatch(lost, 'p1')).toBe(
      `Match over. Kererū won. ${DOWN_LOSS} Your rating is 984, down 16.`,
    );
    expect(downLossText(lost, 'p2')).toBeNull();
    expect(downLossText(rankedOver(), 'p1')).toBeNull();
    // A party's match says 'Left' of a player who came back to watch.
    expect(downLossText({ ...lost, ranked: null }, 'p1')).toBeNull();
    expect(downLossText({ ...lost, phase: 'results' }, 'p1')).toBeNull();
  });

  const PARTY = { label: 'Leave party', question: 'Leave this party?', to: '/party' };
  const RANKED = { label: 'Leave match', to: '/ranked' };
  const AS_LOSS = 'Leave? This match will count as a loss.';
  it.each([
    ['a party’s match', matchState(), PARTY],
    ['a party’s results', resultsState(), PARTY],
    ['a ranked match', rankedGuessing(), { ...RANKED, question: AS_LOSS }],
    ['its results', rankedResults(), { ...RANKED, question: AS_LOSS }],
    // It is settled as its last round resolves, and leaving changes nothing any more.
    [
      'its last results',
      rankedResults({ status: 'finished' }),
      { ...RANKED, question: 'Leave this match?' },
    ],
  ])('says what leaving comes to: %s', (_, match, words) => {
    expect(leavingOf(match)).toEqual(words);
  });
});
