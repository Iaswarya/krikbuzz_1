import type {
  BallEvent,
  BatterStats,
  BowlerStats,
  ExtraType,
  FallOfWicket,
  InningsScorecard,
  MatchRecord,
  MatchScorecard,
  OverSummary,
  PredictionBucket,
  TeamConfig,
} from '../src/types.js';

export function formatOvers(legalBalls: number): string {
  const completed = Math.floor(legalBalls / 6);
  const rem = legalBalls % 6;
  return `${completed}.${rem}`;
}

export function getRunsBucket(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function scorePredictionBucket(
  predicted: PredictionBucket,
  actual: PredictionBucket
): number {
  const order: PredictionBucket[] = ['0-5', '6-10', '11+'];
  const pIdx = order.indexOf(predicted);
  const aIdx = order.indexOf(actual);
  if (pIdx === -1 || aIdx === -1) return 0;
  const diff = Math.abs(pIdx - aIdx);
  if (diff === 0) return 10;
  if (diff === 1) return 3;
  return 0;
}

export function buildBallLabel(params: {
  runsBat: number;
  runsExtra: number;
  extraType: ExtraType;
  isWicket: boolean;
}): string {
  const { runsBat, runsExtra, extraType, isWicket } = params;
  if (extraType === 'wide') {
    return runsExtra > 1 ? `WD+${runsExtra - 1}` : 'WD';
  }
  if (extraType === 'noball') {
    if (isWicket) return 'NB+W';
    if (runsBat > 0) return `NB+${runsBat}`;
    return 'NB';
  }
  if (isWicket) return 'W';
  if (extraType === 'bye') return `${runsExtra}B`;
  if (extraType === 'legbye') return `${runsExtra}LB`;
  return String(runsBat);
}

interface CreaseState {
  striker: string;
  nonStriker: string;
  nextBatterIdx: number;
  currentBowler: string;
  legalBalls: number;
  runs: number;
  wickets: number;
}

function getTeamsForInnings(
  match: MatchRecord,
  innings: 1 | 2
): { batting: TeamConfig; bowling: TeamConfig } {
  return innings === 1
    ? { batting: match.teamA, bowling: match.teamB }
    : { batting: match.teamB, bowling: match.teamA };
}

function buildInningsScorecard(
  match: MatchRecord,
  inningsNum: 1 | 2,
  inningsBalls: BallEvent[],
  target: number | null
): InningsScorecard {
  const { batting, bowling } = getTeamsForInnings(match, inningsNum);
  const batterMap = new Map<string, BatterStats>();
  const bowlerMap = new Map<string, BowlerStats>();
  const fallOfWickets: FallOfWicket[] = [];
  const overMap = new Map<number, OverSummary>();

  let orderCounter = 0;
  const ensureBatter = (name: string): BatterStats => {
    let entry = batterMap.get(name);
    if (!entry) {
      entry = {
        name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        isOut: false,
        dismissal: null,
        isOnStrike: false,
        isAtCrease: false,
        order: orderCounter++,
      };
      batterMap.set(name, entry);
    }
    return entry;
  };

  const ensureBowler = (name: string): BowlerStats => {
    let entry = bowlerMap.get(name);
    if (!entry) {
      entry = {
        name,
        overs: '0.0',
        legalBalls: 0,
        maidens: 0,
        runs: 0,
        wickets: 0,
        economy: 0,
        wides: 0,
        noBalls: 0,
        isCurrent: false,
      };
      bowlerMap.set(name, entry);
    }
    return entry;
  };

  // Seed opening pair
  ensureBatter(batting.battingOrder[0]);
  ensureBatter(batting.battingOrder[1]);

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let partnershipRuns = 0;
  let partnershipBalls = 0;
  let wides = 0;
  let noBalls = 0;
  let byes = 0;
  let legByes = 0;

  let currentStriker = batting.battingOrder[0];
  let currentNonStriker = batting.battingOrder[1];
  let nextBatterIdx = 2;
  let currentBowler = bowling.bowlers[0];

  for (const ball of inningsBalls) {
    const batter = ensureBatter(ball.batter);
    const bowler = ensureBowler(ball.bowler);
    ensureBatter(ball.nonStriker);

    runs += ball.runsTotal;
    partnershipRuns += ball.runsTotal;

    if (ball.extraType === 'wide') {
      wides += ball.runsExtra;
      bowler.wides += 1;
      bowler.runs += ball.runsTotal;
    } else if (ball.extraType === 'noball') {
      noBalls += 1;
      bowler.noBalls += 1;
      bowler.runs += ball.runsTotal;
      batter.runs += ball.runsBat;
      if (ball.runsBat === 4) batter.fours += 1;
      if (ball.runsBat === 6) batter.sixes += 1;
    } else if (ball.extraType === 'bye') {
      byes += ball.runsExtra;
      batter.balls += 1;
      partnershipBalls += 1;
    } else if (ball.extraType === 'legbye') {
      legByes += ball.runsExtra;
      batter.balls += 1;
      partnershipBalls += 1;
    } else {
      batter.runs += ball.runsBat;
      batter.balls += 1;
      partnershipBalls += 1;
      bowler.runs += ball.runsBat;
      if (ball.runsBat === 4) batter.fours += 1;
      if (ball.runsBat === 6) batter.sixes += 1;
    }

    if (ball.isLegal) {
      legalBalls += 1;
      bowler.legalBalls += 1;
    }

    // Track over summaries
    let ov = overMap.get(ball.over);
    if (!ov) {
      ov = {
        over: ball.over,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        complete: false,
        bucket: '0-5',
        balls: [],
      };
      overMap.set(ball.over, ov);
    }
    ov.runs += ball.runsTotal;
    if (ball.isWicket) ov.wickets += 1;
    if (ball.isLegal) ov.legalBalls += 1;
    ov.complete = ov.legalBalls >= 6;
    ov.bucket = getRunsBucket(ov.runs);
    ov.balls.push({
      seq: ball.seq,
      label: ball.label,
      runsTotal: ball.runsTotal,
      isWicket: ball.isWicket,
      isLegal: ball.isLegal,
    });

    // Advance strike & wickets exactly mirroring simulator rules
    let s = ball.batter;
    let ns = ball.nonStriker;

    if (ball.isWicket) {
      wickets += 1;
      const outName = ball.dismissedBatter ?? ball.batter;
      const outBatter = ensureBatter(outName);
      outBatter.isOut = true;
      const wType = ball.wicketType ?? 'caught';
      if (wType === 'bowled') outBatter.dismissal = `b ${ball.bowler}`;
      else if (wType === 'lbw') outBatter.dismissal = `lbw b ${ball.bowler}`;
      else if (wType === 'run out') outBatter.dismissal = `run out`;
      else if (wType === 'stumped') outBatter.dismissal = `st b ${ball.bowler}`;
      else outBatter.dismissal = `c fielder b ${ball.bowler}`;

      if (wType !== 'run out') {
        bowler.wickets += 1;
      }

      fallOfWickets.push({
        wicketNumber: wickets,
        score: runs,
        overs: formatOvers(legalBalls),
        batter: outName,
        bowler: ball.bowler,
        wicketType: wType,
      });

      partnershipRuns = 0;
      partnershipBalls = 0;

      if (nextBatterIdx < batting.battingOrder.length) {
        const incoming = batting.battingOrder[nextBatterIdx++];
        ensureBatter(incoming);
        if (outName === s) s = incoming;
        else ns = incoming;
      }
    } else {
      const runningRuns = ball.extraType === 'wide' ? ball.runsExtra - 1 : ball.runsBat + (ball.extraType === 'bye' || ball.extraType === 'legbye' ? ball.runsExtra : 0);
      if (runningRuns % 2 === 1) {
        [s, ns] = [ns, s];
      }
    }

    if (ball.isLegal && legalBalls % 6 === 0) {
      [s, ns] = [ns, s];
      const completedOvers = legalBalls / 6;
      currentBowler = bowling.bowlers[completedOvers % bowling.bowlers.length];
    } else {
      currentBowler = ball.bowler;
    }

    currentStriker = s;
    currentNonStriker = ns;
  }

  // Compute maiden overs
  for (const ov of overMap.values()) {
    if (ov.complete && ov.runs === 0) {
      // Attribute maiden to the bowler of that over's last ball
      const lastInOver = [...inningsBalls].reverse().find((b) => b.over === ov.over);
      if (lastInOver) {
        const b = bowlerMap.get(lastInOver.bowler);
        if (b) b.maidens += 1;
      }
    }
  }

  const maxLegalBalls = match.oversLimit * 6;
  const targetReached = target !== null && runs >= target;
  const isComplete = wickets >= 10 || legalBalls >= maxLegalBalls || targetReached;

  const batters = [...batterMap.values()]
    .map((b) => ({
      ...b,
      strikeRate: b.balls > 0 ? Number(((b.runs / b.balls) * 100).toFixed(1)) : 0,
      isOnStrike: !isComplete && !b.isOut && b.name === currentStriker,
      isAtCrease:
        !isComplete && !b.isOut && (b.name === currentStriker || b.name === currentNonStriker),
    }))
    .sort((a, b) => a.order - b.order);

  const bowlers = [...bowlerMap.values()].map((b) => ({
    ...b,
    overs: formatOvers(b.legalBalls),
    economy: b.legalBalls > 0 ? Number((b.runs / (b.legalBalls / 6)).toFixed(2)) : 0,
    isCurrent: !isComplete && b.name === currentBowler,
  }));

  const runRate = legalBalls > 0 ? Number((runs / (legalBalls / 6)).toFixed(2)) : 0;
  const ballsRemaining = Math.max(0, maxLegalBalls - legalBalls);
  const requiredRuns = target !== null ? Math.max(0, target - runs) : null;
  const requiredRate =
    requiredRuns !== null && ballsRemaining > 0 && requiredRuns > 0
      ? Number((requiredRuns / (ballsRemaining / 6)).toFixed(2))
      : requiredRuns === 0
        ? 0
        : null;

  return {
    innings: inningsNum,
    battingTeam: batting.name,
    battingShort: batting.shortName,
    bowlingTeam: bowling.name,
    bowlingShort: bowling.shortName,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate,
    target,
    requiredRuns,
    requiredRate,
    ballsRemaining,
    isComplete,
    batters,
    bowlers,
    fallOfWickets,
    overSummaries: [...overMap.values()].sort((a, b) => a.over - b.over),
    currentPartnership: {
      runs: partnershipRuns,
      balls: partnershipBalls,
    },
    extras: {
      total: wides + noBalls + byes + legByes,
      wides,
      noBalls,
      byes,
      legByes,
    },
  };
}

export function computeMatchScorecard(
  match: MatchRecord,
  cycleBalls: BallEvent[]
): MatchScorecard {
  const inn1Balls = cycleBalls.filter((b) => b.innings === 1);
  const inn2Balls = cycleBalls.filter((b) => b.innings === 2);

  const inn1 = buildInningsScorecard(match, 1, inn1Balls, null);
  const target = inn1.isComplete ? inn1.runs + 1 : null;

  const innings: InningsScorecard[] = [inn1];
  let currentInnings: 1 | 2 = 1;
  let status: MatchScorecard['status'] = 'live';
  let resultText: string | null = null;

  if (inn1.isComplete && (inn2Balls.length > 0 || match.status === 'completed' || match.status === 'live')) {
    const inn2 = buildInningsScorecard(match, 2, inn2Balls, target);
    if (inn2Balls.length > 0 || match.status === 'innings_break' || match.status === 'completed') {
      innings.push(inn2);
      if (inn2Balls.length > 0) {
        currentInnings = 2;
      }
      if (inn2.isComplete) {
        status = 'completed';
        if (target !== null && inn2.runs >= target) {
          resultText = `${inn2.battingTeam} won by ${10 - inn2.wickets} wicket${10 - inn2.wickets === 1 ? '' : 's'}`;
        } else if (inn2.runs === inn1.runs) {
          resultText = 'Match tied';
        } else {
          const margin = inn1.runs - inn2.runs;
          resultText = `${inn1.battingTeam} won by ${margin} run${margin === 1 ? '' : 's'}`;
        }
      } else if (inn2Balls.length === 0) {
        status = 'innings_break';
        resultText = `${inn2.battingTeam} need ${target} runs to win`;
      }
    } else if (inn1.isComplete && inn2Balls.length === 0) {
      status = 'innings_break';
    }
  }

  const startedOvers: Record<string, boolean> = {};
  const completedOvers: Record<string, boolean> = {};
  for (const inn of innings) {
    for (const ov of inn.overSummaries) {
      startedOvers[`${inn.innings}:${ov.over}`] = true;
      if (ov.complete) {
        completedOvers[`${inn.innings}:${ov.over}`] = true;
      }
    }
  }

  const activeInn =
    currentInnings === 2 && innings[1] ? innings[1] : innings[0];
  const activeOver = Math.min(
    match.oversLimit,
    Math.floor(activeInn.legalBalls / 6) + 1
  );

  let nextPredictableOver: number | null = null;
  if (status === 'completed') {
    nextPredictableOver = null;
  } else if (status === 'innings_break') {
    nextPredictableOver = 1;
  } else {
    const candidate = activeOver + 1;
    // Allow predicting over 1 if zero balls bowled in innings
    if (activeInn.legalBalls === 0 && !startedOvers[`${activeInn.innings}:1`]) {
      nextPredictableOver = 1;
    } else if (candidate <= match.oversLimit) {
      nextPredictableOver = candidate;
    }
  }

  const lastBall = cycleBalls[cycleBalls.length - 1] ?? null;

  return {
    matchId: match.id,
    cycle: match.cycle,
    status,
    currentInnings,
    target,
    resultText,
    oversLimit: match.oversLimit,
    latestSeq: match.latestSeq,
    lastBallLabel: lastBall ? lastBall.label : null,
    innings,
    activeOver,
    nextPredictableOver,
    startedOvers,
    completedOvers,
  };
}

export function getNextDeliveryContext(
  match: MatchRecord,
  cycleBalls: BallEvent[]
): {
  needsInningsSwitch: boolean;
  matchComplete: boolean;
  innings: 1 | 2;
  state: CreaseState;
  overNumber: number;
  ballInOver: number;
} {
  const scorecard = computeMatchScorecard(match, cycleBalls);
  const inn1 = scorecard.innings[0];

  if (scorecard.status === 'completed') {
    return {
      needsInningsSwitch: false,
      matchComplete: true,
      innings: 2,
      state: {
        striker: match.teamB.battingOrder[0],
        nonStriker: match.teamB.battingOrder[1],
        nextBatterIdx: 2,
        currentBowler: match.teamA.bowlers[0],
        legalBalls: 0,
        runs: 0,
        wickets: 0,
      },
      overNumber: 1,
      ballInOver: 1,
    };
  }

  const inn1Done = inn1.isComplete;
  const innings: 1 | 2 = inn1Done ? 2 : 1;
  const { batting, bowling } = getTeamsForInnings(match, innings);
  const relevantBalls = cycleBalls.filter((b) => b.innings === innings);

  let striker = batting.battingOrder[0];
  let nonStriker = batting.battingOrder[1];
  let nextBatterIdx = 2;
  let legalBalls = 0;
  let runs = 0;
  let wickets = 0;

  for (const ball of relevantBalls) {
    runs += ball.runsTotal;
    if (ball.isLegal) legalBalls += 1;

    let s = ball.batter;
    let ns = ball.nonStriker;
    if (ball.isWicket) {
      wickets += 1;
      const outName = ball.dismissedBatter ?? ball.batter;
      if (nextBatterIdx < batting.battingOrder.length) {
        const incoming = batting.battingOrder[nextBatterIdx++];
        if (outName === s) s = incoming;
        else ns = incoming;
      }
    } else {
      const runningRuns =
        ball.extraType === 'wide'
          ? ball.runsExtra - 1
          : ball.runsBat +
            (ball.extraType === 'bye' || ball.extraType === 'legbye' ? ball.runsExtra : 0);
      if (runningRuns % 2 === 1) {
        [s, ns] = [ns, s];
      }
    }

    if (ball.isLegal && legalBalls % 6 === 0) {
      [s, ns] = [ns, s];
    }

    striker = s;
    nonStriker = ns;
  }

  const completedOvers = Math.floor(legalBalls / 6);
  const currentBowler = bowling.bowlers[completedOvers % bowling.bowlers.length];
  const overNumber = Math.min(match.oversLimit, completedOvers + 1);
  const ballInOver = (legalBalls % 6) + 1;

  return {
    needsInningsSwitch: inn1Done && relevantBalls.length === 0,
    matchComplete: false,
    innings,
    state: {
      striker,
      nonStriker,
      nextBatterIdx,
      currentBowler,
      legalBalls,
      runs,
      wickets,
    },
    overNumber,
    ballInOver,
  };
}

export function buildMatchFactSheet(
  match: MatchRecord,
  scorecard: MatchScorecard,
  cycleBalls: BallEvent[]
): Record<string, unknown> {
  const allBatters = scorecard.innings.flatMap((inn) =>
    inn.batters.map((b) => ({
      team: inn.battingTeam,
      innings: inn.innings,
      name: b.name,
      runs: b.runs,
      balls: b.balls,
      fours: b.fours,
      sixes: b.sixes,
      strikeRate: b.strikeRate,
      isOut: b.isOut,
      dismissal: b.dismissal,
      currentlyBatting: b.isAtCrease,
      onStrike: b.isOnStrike,
    }))
  );

  const allBowlers = scorecard.innings.flatMap((inn) =>
    inn.bowlers.map((b) => ({
      team: inn.bowlingTeam,
      innings: inn.innings,
      name: b.name,
      overs: b.overs,
      maidens: b.maidens,
      runsConceded: b.runs,
      wickets: b.wickets,
      economy: b.economy,
      wides: b.wides,
      noBalls: b.noBalls,
      isCurrentBowler: b.isCurrent,
    }))
  );

  const topScorer = [...allBatters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0] ?? null;
  const topWicketTaker =
    [...allBowlers].sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded)[0] ??
    null;

  return {
    matchTitle: match.title,
    venue: match.venue,
    format: match.format,
    oversLimit: match.oversLimit,
    toss: match.tossSummary,
    status: scorecard.status,
    result: scorecard.resultText,
    currentInnings: scorecard.currentInnings,
    target: scorecard.target,
    totalDeliveriesRecordedInCycle: cycleBalls.length,
    latestSequenceNumber: scorecard.latestSeq,
    inningsTotals: scorecard.innings.map((inn) => ({
      innings: inn.innings,
      battingTeam: inn.battingTeam,
      bowlingTeam: inn.bowlingTeam,
      runs: inn.runs,
      wickets: inn.wickets,
      overs: inn.overs,
      runRate: inn.runRate,
      requiredRuns: inn.requiredRuns,
      requiredRunRate: inn.requiredRate,
      ballsRemaining: inn.ballsRemaining,
      extras: inn.extras,
      currentPartnership: inn.currentPartnership,
      fallOfWickets: inn.fallOfWickets,
      overByOverRuns: inn.overSummaries.map((o) => ({
        over: o.over,
        runs: o.runs,
        wickets: o.wickets,
        complete: o.complete,
        bucket: o.bucket,
      })),
    })),
    highlightsLeader: {
      topScorer: topScorer
        ? {
            name: topScorer.name,
            team: topScorer.team,
            runs: topScorer.runs,
            balls: topScorer.balls,
            fours: topScorer.fours,
            sixes: topScorer.sixes,
            strikeRate: topScorer.strikeRate,
          }
        : null,
      leadingWicketTaker:
        topWicketTaker && topWicketTaker.wickets > 0
          ? {
              name: topWicketTaker.name,
              team: topWicketTaker.team,
              wickets: topWicketTaker.wickets,
              runsConceded: topWicketTaker.runsConceded,
              overs: topWicketTaker.overs,
              economy: topWicketTaker.economy,
            }
          : null,
    },
    battingScorecard: allBatters,
    bowlingScorecard: allBowlers,
    last12Deliveries: cycleBalls.slice(-12).map((b) => ({
      seq: b.seq,
      innings: b.innings,
      overBall: `${b.over - 1}.${b.ballInOver}`,
      batter: b.batter,
      bowler: b.bowler,
      label: b.label,
      runsTotal: b.runsTotal,
      isWicket: b.isWicket,
      wicketType: b.wicketType,
      shot: b.shotDescription,
    })),
  };
}
