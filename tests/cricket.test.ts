import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildBallLabel,
  buildMatchFactSheet,
  computeMatchScorecard,
  formatOvers,
  getRunsBucket,
  scorePredictionBucket,
} from '../server/cricket.js';
import type { BallEvent, MatchRecord } from '../src/types.js';

const mockMatch: MatchRecord = {
  id: 'unit-test',
  title: 'Alpha XI vs Beta XI',
  shortTitle: 'ALP vs BET',
  venue: 'Test Oval',
  format: 'T2',
  oversLimit: 2,
  status: 'live',
  cycle: 1,
  tossSummary: 'Alpha won toss',
  isDemo: false,
  latestSeq: 0,
  updatedAt: '2026-01-01T00:00:00.000Z',
  teamA: {
    name: 'Alpha XI',
    shortName: 'ALP',
    color: '#0F6A3E',
    battingOrder: ['Batter 1', 'Batter 2', 'Batter 3', 'Batter 4'],
    bowlers: ['Alpha Bowler 1', 'Alpha Bowler 2'],
  },
  teamB: {
    name: 'Beta XI',
    shortName: 'BET',
    color: '#1D4ED8',
    battingOrder: ['Beta 1', 'Beta 2', 'Beta 3', 'Beta 4'],
    bowlers: ['Beta Bowler 1', 'Beta Bowler 2'],
  },
};

function makeBall(overrides: Partial<BallEvent> & { seq: number }): BallEvent {
  const runsBat = overrides.runsBat ?? 0;
  const runsExtra = overrides.runsExtra ?? 0;
  const extraType = overrides.extraType ?? 'none';
  const isLegal = extraType !== 'wide' && extraType !== 'noball';
  const isWicket = overrides.isWicket ?? false;
  return {
    seq: overrides.seq,
    matchId: 'unit-test',
    cycle: 1,
    innings: overrides.innings ?? 1,
    over: overrides.over ?? 1,
    ballInOver: overrides.ballInOver ?? 1,
    legalBall: isLegal,
    isLegal,
    runsBat,
    runsExtra,
    runsTotal: runsBat + runsExtra,
    extraType,
    isWicket,
    wicketType: isWicket ? overrides.wicketType ?? 'bowled' : null,
    dismissedBatter: isWicket ? overrides.dismissedBatter ?? overrides.batter ?? 'Batter 1' : null,
    batter: overrides.batter ?? 'Batter 1',
    nonStriker: overrides.nonStriker ?? 'Batter 2',
    bowler: overrides.bowler ?? 'Beta Bowler 1',
    shotDescription: 'test shot',
    commentary: null,
    commentaryStatus: 'pending',
    label: buildBallLabel({ runsBat, runsExtra, extraType, isWicket }),
    scoreAfter: { runs: 0, wickets: 0, overs: '0.0', legalBalls: 0 },
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

test('formatOvers counts legal balls only', () => {
  assert.equal(formatOvers(0), '0.0');
  assert.equal(formatOvers(5), '0.5');
  assert.equal(formatOvers(6), '1.0');
  assert.equal(formatOvers(13), '2.1');
});

test('prediction buckets and scoring award 10 exact, 3 adjacent, 0 miss', () => {
  assert.equal(getRunsBucket(0), '0-5');
  assert.equal(getRunsBucket(5), '0-5');
  assert.equal(getRunsBucket(6), '6-10');
  assert.equal(getRunsBucket(10), '6-10');
  assert.equal(getRunsBucket(11), '11+');

  assert.equal(scorePredictionBucket('6-10', '6-10'), 10);
  assert.equal(scorePredictionBucket('0-5', '6-10'), 3);
  assert.equal(scorePredictionBucket('11+', '6-10'), 3);
  assert.equal(scorePredictionBucket('0-5', '11+'), 0);
  assert.equal(scorePredictionBucket('11+', '0-5'), 0);
});

test('scorecard tracks wides, no-balls, legal overs, run rate, and wickets accurately', () => {
  const balls: BallEvent[] = [
    makeBall({ seq: 1, ballInOver: 1, runsBat: 4, batter: 'Batter 1', nonStriker: 'Batter 2' }),
    makeBall({ seq: 2, ballInOver: 2, runsBat: 0, runsExtra: 1, extraType: 'wide', batter: 'Batter 1', nonStriker: 'Batter 2' }),
    makeBall({ seq: 3, ballInOver: 2, runsBat: 2, runsExtra: 1, extraType: 'noball', batter: 'Batter 1', nonStriker: 'Batter 2' }),
    makeBall({ seq: 4, ballInOver: 2, isWicket: true, wicketType: 'bowled', batter: 'Batter 1', nonStriker: 'Batter 2' }),
    makeBall({ seq: 5, ballInOver: 3, runsBat: 6, batter: 'Batter 3', nonStriker: 'Batter 2' }),
    makeBall({ seq: 6, ballInOver: 4, runsBat: 1, batter: 'Batter 3', nonStriker: 'Batter 2' }),
  ];

  const sc = computeMatchScorecard({ ...mockMatch, latestSeq: 6 }, balls);
  const inn1 = sc.innings[0];

  // Total runs: 4 + 1(wd) + 3(nb+2) + 0(W) + 6 + 1 = 15
  assert.equal(inn1.runs, 15);
  assert.equal(inn1.wickets, 1);
  // Only 4 legal balls (wide and noball do not increment legalBalls)
  assert.equal(inn1.legalBalls, 4);
  assert.equal(inn1.overs, '0.4');
  // Run rate = 15 / (4/6) = 22.5
  assert.equal(inn1.runRate, 22.5);
  assert.equal(inn1.extras.wides, 1);
  assert.equal(inn1.extras.noBalls, 1);

  const batter1 = inn1.batters.find((b) => b.name === 'Batter 1')!;
  // Batter 1 got 4 (legal) + 2 (off noball) = 6 runs, faced 2 legal balls (wide excluded, noball excluded)
  assert.equal(batter1.runs, 6);
  assert.equal(batter1.balls, 2);
  assert.equal(batter1.isOut, true);
  assert.equal(batter1.dismissal, 'b Beta Bowler 1');

  const factSheet = buildMatchFactSheet({ ...mockMatch, latestSeq: 6 }, sc, balls) as {
    highlightsLeader: { topScorer: { name: string; runs: number } };
  };
  assert.equal(factSheet.highlightsLeader.topScorer.name, 'Batter 3');
  assert.equal(factSheet.highlightsLeader.topScorer.runs, 7);
});
