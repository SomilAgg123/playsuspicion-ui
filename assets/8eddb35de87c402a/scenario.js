import { collectiveQuestion, revealFrame, revealTiming } from './reveal.js';
import { missions } from './missions.js';
import { killPrompts, KILL_WINDOW_MS, defaultTaskTriggerBudget, needsTaskPartner, taskPlacements, publicTaskPlacements } from './party-tasks.js';
import { canBeBarkeep, roles, formatRoleTask } from './roles.js';
import { drawEventDrinks, saloonBasePortions, taskDrinkAssignments } from './drinking-plans.js';

const names = ['Priya', 'Sam', 'Chad', 'Maya', 'Jordan', 'Bea', 'Lee'];

const triggerBudget = defaultTaskTriggerBudget(names.length + 1);
// The solo walkthrough joins a sample room three qualifying events before Showdown.
const startingTriggers = triggerBudget - 3;

export function createScenario(team = 'outlaws', { legacy = false } = {}) {
  return {
    screen: 'S01', canJoin: true, canViewRole: false, player: { name: '', drunkNumber: null },
    information: {
      ...(team === 'townsfolk' ? { team: 'Townsfolk', role: 'Socrates' } :
        { team: 'Outlaws', role: 'Hired Gun', otherOutlaws: legacy ? ['Priya (Gang Boss)', 'Sam'] : ['Priya (Gang Boss)'] }),
      mission: 'Get Chad to say "monster mash"',
    },
    otherPlayers: names.map((name, index) => ({ id: `sample-${index}`, name })),
    arrived: false, legacy, triggerCount: startingTriggers,
  };
}

function sampleQuestion(state, step, now) {
  const { question, choices, result } = collectiveQuestion(step, {
    dead: state.dead, spiesOn: state.missions.spiesOn, spyGuess: state.spyGuess,
    missionConfirmed: state.information.missionConfirmed, hasMission: true,
  });
  const view = { ...state, progression: { ...state.progression, step } };
  return choices ? { ...view, screen: 'reveal-input', reveal: { id: step, question, choices } }
    : { ...view, screen: 'reveal-waiting', reveal: { id: step }, timing: revealTiming(now + 1000), sampleResult: result };
}

export function createRevealScenario(team, step = 'deaths', spyGuess) {
  return sampleQuestion({
    ...createVoteScenario(team, 'discussion'), spyGuess, progression: { gathering: spyGuess == null ? 1 : 2 },
  }, step, 0);
}

function townVote(state, now) {
  const roster = sampleRoster(state).filter(p => !state.dead || p.id !== 'self')
    .map(({ id, name }) => ({ id, name, returned: false }));
  return { ...state, screen: 'night-vote', voteStartedAt: now,
    progression: { ...state.progression, step: 'town-vote' },
    vote: { id: 'sample-town', kind: 'town', selfId: 'self', canVote: !state.dead,
      candidates: state.dead ? [] : state.otherPlayers, roster } };
}

export function createVoteScenario(team, mode, now = 0) {
  if (!['discussion', 'majority', 'split', 'spectator'].includes(mode)) return;
  const state = {
    ...createScenario(team), screen: 'discussion', arrived: true, canViewRole: true,
    player: { name: 'Alex', drunkNumber: 6, drinkingPlan: 'buzz' },
    missions: { spiesOn: 'Bea' }, progression: { gathering: 1, step: 'discussion' },
  };
  if (mode === 'discussion') return state;
  return townVote({ ...state, dead: mode === 'spectator', split: mode === 'split' }, now);
}

export function sampleHostCommand(state) {
  if (state.progression?.step === 'discussion') return 'Open Voting';
  if (state.progression?.step === 'free-play') return state.progression.gathering === 2 ? 'Start Final Showdown' : 'Start Next Saloon';
}

export function callGathering(state, now) {
  if (!sampleHostCommand(state)) return state;
  if (state.screen === 'discussion') return townVote({ ...state, split: true }, now);
  const { killOrders, draft, ...rest } = state;
  return sampleQuestion({ ...rest, savedDraft: draft?.message, progression: { gathering: state.progression.gathering + 1 } }, 'deaths', now);
}

export function createShowdownScenario(team, mode) {
  if (!['in', 'out', 'team'].includes(mode)) return;
  const state = createVoteScenario(mode === 'team' ? 'outlaws' : team, 'discussion');
  if (mode === 'team') state.information.role = 'Mussolini';
  state.information.missionConfirmed = mode !== 'out';
  return { ...state, screen: 'showdown-announcement', sampleShowdown: mode,
    progression: { gathering: 3, step: 'showdown-eligibility' } };
}

function sampleWinner(state) {
  const circle = state.sampleCircle.filter(p => p.id !== state.sampleEliminated);
  const winner = circle.some(p => p.team === 'Outlaws') ? 'Outlaws' : 'Townsfolk';
  return { ...state, screen: 'showdown-end', progression: { gathering: 3, step: 'winner' }, outcome: { winner, circle } };
}

function sampleAchievements(state) {
  const partner = state.information.team === 'Outlaws' ? 'Socrates' : 'Hired Gun';
  const characters = [state.information.role, 'Gang Boss', 'Lord Varys', 'Karen', 'Detective', 'Sheriff', partner, 'Trump'];
  const achievements = sampleRoster(state).map(({ name }, index) => {
    const role = characters[index];
    const objective = formatRoleTask(role, { playerCount: characters.length, targetName: 'Priya' });
    let achieved = role === 'Karen' ? state.sampleEliminated === 'sample-0' : [0, 2, 4, 7].includes(index);
    if (index === 0 && state.sampleShowdown === 'walkthrough' && role === 'Socrates') {
      achieved = state.sent > 0 && state.sent === state.opportunities;
    }
    return { name, role, objective, achieved };
  });
  return { screen: 'showdown-achievements', progression: { gathering: 3, step: 'achievements' }, achievements };
}

const samples = new Map([
  ['boss', 'Gang Boss'], ['gossip', 'Saloon Gossip'], ['socrates', 'Socrates'],
  ['detective', 'Detective'], ['sheriff', 'Sheriff'], ['barkeep', 'The Barkeep'],
  ['trump', 'Trump'], ['victim', 'Hired Gun'], ['waiting', 'Hired Gun'],
]);

export function createCharacterScenario(sample) {
  const role = samples.get(sample);
  if (!role) return;
  const state = createScenario(roles[role].team.toLowerCase());
  state.information.role = role;
  if (role === 'Gang Boss') state.information.otherOutlaws = ['Priya'];
  return sampleCharacter({
    ...state, arrived: true, canViewRole: true, player: { name: 'Alex', drunkNumber: 6, drinkingPlan: 'buzz' },
    missions: { spiesOn: 'Bea' }, progression: { gathering: 1 },
  }, sample);
}

function sampleCharacter(state, sample) {
  const { role } = state.information;
  const next = { ...state, screen: 'characters', progression: { ...state.progression, step: 'characters' } };
  if (sample === 'victim') return { ...next, screen: 'sheriff-reveal', dead: true };
  if (state.dead) return next;
  if (sample === 'waiting') next.sampleMessages = [
    { id: 'one', message: 'Watch the card table.' },
    { id: 'two', order: true, message: 'Keep an eye on Bea.' },
  ];
  if (['Gang Boss', 'Saloon Gossip', 'Socrates'].includes(role)) {
    next.opportunities = (state.opportunities ?? 0) + 1;
    next.ability = { type: 'send-dispatch', message: sample ? 'Watch the card table.' : state.savedDraft ?? '' };
  } else if (role === 'Detective' || role === 'Sheriff') {
    next.ability = { type: role === 'Detective' ? 'investigate' : 'sheriff-kill', candidates: state.otherPlayers };
  } else if (role === 'The Barkeep') next.ability = { type: 'report-finish', targetId: 'sample-1', name: 'Sam' };
  else if (role === 'Trump') next.ability = { type: 'report-defense' };
  return next;
}

function sampleCharacterAction(state, action, now) {
  if (action.gathering !== state.progression.gathering) return state;
  if (state.screen === 'sheriff-reveal') {
    return action.type === 'acknowledge-sheriff' ? { ...state, screen: 'characters' } : state;
  }
  if (state.dispatchMessage) {
    if (action.type !== 'dismiss-dispatch' || state.dispatchMessage.id !== action.messageId) return state;
    const [dispatchMessage, ...sampleMessages] = state.sampleMessages ?? [];
    return { ...state, dispatchMessage, sampleMessages, nextAt: now + 1800 };
  }
  if (state.screen !== 'characters') return state;
  if (action.type === 'continue-character') {
    const [dispatchMessage, ...sampleMessages] = state.sampleMessages ?? [];
    return { ...state, screen: 'character-waiting', canViewRole: false, missions: undefined, ability: undefined,
      dispatchMessage, sampleMessages, nextAt: now + 1800 };
  }
  if (!state.ability || action.type !== state.ability.type) return state;
  const next = { ...state, ability: undefined, information: { ...state.information } };
  if (action.type === 'send-dispatch') {
    if (!action.message?.trim()) return state;
    next.sent = (state.sent ?? 0) + 1;
    next.information.roleProgress = `Messages sent: ${next.sent}.`;
    if (state.information.role !== 'Gang Boss') next.dispatchMessage = { id: 'own', message: action.message.trim() };
  } else if (action.type === 'investigate') {
    const target = state.otherPlayers.find(other => other.id === action.targetId);
    if (!target) return state;
    next.information.roleProgress = target.name + (target.name === 'Priya' ? ' · Outlaws · Gang Boss' : ' · Townsfolk · Karen');
  } else if (action.type === 'sheriff-kill') {
    if (!action.confirmed || !state.otherPlayers.some(other => other.id === action.targetId)) return state;
    next.information.roleProgress = 'You used your one elimination.';
  } else if (action.type === 'report-finish') next.information.roleProgress = 'Drinks finished: 1.';
  else next.information.roleProgress = 'You defended a suspect.';
  return next;
}

function sampleDrinks(state, now, placements) {
  const players = sampleRoster(state);
  const portions = saloonBasePortions(players.length);
  // Keep the visitor in each sample draw so both private responses can be exercised.
  const assignments = placements ? taskDrinkAssignments(placements, players, portions)
    : drawEventDrinks(players, () => 0, portions);
  const own = assignments.find(item => item.playerId === 'self');
  const steps = { deaths: 'death-drinks', 'group-task': 'task-drinks', 'spy-guesses': 'spy-drinks',
    'mission-reports': 'mission-drinks', 'town-vote': 'vote-drinks', 'showdown-ballots': 'showdown-ballots' };
  const step = steps[state.progression.step];
  const progression = { ...state.progression, step };
  return own ? { ...state, progression, screen: 'drink', drink: { id: step, amount: own.amount } }
    : { ...state, progression, screen: 'drink-waiting', nextAt: now + 1800 };
}

function afterDrinks(state, now) {
  const { progression, nextAt, ...rest } = state;
  if (progression.step === 'showdown-ballots') return sampleWinner(rest);
  if (progression.step === 'vote-drinks') {
    const view = { ...rest, screen: 'S07', progression: { ...progression, step: 'free-play' } };
    if (progression.gathering === 1 && !view.dead && view.information.role === 'Socrates') view.draft = { gathering: 2, message: '' };
    return view;
  }
  if (progression.step === 'death-drinks') {
    return { ...rest, screen: 'task-event', progression: { ...progression, step: 'group-task' },
      task: { key: ['birthday', 'red-item', 'eye-contact'][progression.gathering - 1], stage: 'ready' }, taskStartedAt: now, finishOrder: [] };
  }
  if (progression.step === 'mission-drinks') {
    if (progression.gathering === 3) {
      return { ...rest, screen: 'showdown-announcement', sampleShowdown: 'walkthrough',
        progression: { gathering: 3, step: 'showdown-eligibility' } };
    }
    return sampleCharacter({ ...rest, progression });
  }
  const step = progression.step === 'task-drinks' ? 'spy-guesses' : 'mission-reports';
  return sampleQuestion({ ...rest, progression }, step, now);
}

function sampleReveal(state, now) {
  const { timing, nextAt } = state;
  if (nextAt !== undefined) {
    if (now < nextAt) return state;
    const { reveal, nextAt: finished, ...privateView } = state;
    if (state.sampleShowdown && !state.sampleEliminated) {
      return state.sampleContinue ? sampleBallot(privateView, 'elimination', now) : sampleWinner(privateView);
    }
    return sampleDrinks(privateView, now);
  }
  if (!timing) return state;
  if (now >= timing.resultAt) {
    const { timing: elapsed, sampleResult: result, sampleStandings, count, ...rest } = state;
    if (sampleStandings) return { ...rest, screen: 'vote-results', reveal: { id: state.reveal.id, result }, voteResult: sampleStandings };
    return { ...rest, screen: 'reveal-result', reveal: { id: state.reveal.id, result } };
  }
  const { screen, count } = revealFrame(timing, now);
  return screen === state.screen && count === state.count ? state : { ...state, screen, count };
}

export function acceptsPassword(value) { return typeof value === 'string' && value.trim().toLowerCase() === 'outlaws'; }

export function tick(state, now, randomInt = max => Math.floor(Math.random() * max)) {
  if (state.reveal) return sampleReveal(state, now);
  if (state.screen === 'showdown-waiting' && state.sampleShowdown && now >= state.nextAt) {
    const { nextAt, ...ready } = state;
    return ready.sampleCircle.length <= 2 ? sampleWinner(ready) : sampleBallot(ready, 'circle', now);
  }
  if (state.screen === 'character-waiting' && !state.dispatchMessage && now >= state.nextAt) {
    return { ...state, screen: 'discussion', nextAt: undefined, canViewRole: true, missions: { spiesOn: 'Bea' },
      progression: { ...state.progression, step: 'discussion' } };
  }
  if (state.screen === 'drink-waiting' && now >= state.nextAt) return afterDrinks(state, now);
  if (state.screen === 'task-waiting' && now >= state.nextAt) {
    const { task, nextAt, finishOrder, taskStartedAt, samplePlacements, ...rest } = state;
    return sampleDrinks(rest, now, samplePlacements);
  }
  if (state.sampleShowdown && state.screen === 'night-vote' && !state.vote.canVote && now >= state.voteStartedAt + 2000) {
    return sampleVerdict(state, undefined, now);
  }
  if (state.progression && !['group-task', 'town-vote'].includes(state.progression.step)) return state;
  if (now >= state.drinkVerificationAt) state = { ...state, drinkVerificationAt: undefined };
  state = nextSampleDrink(state);
  if (state.killTask && now >= state.killTask.endsAt) state = { ...state, killTask: undefined };
  if (state.screen === 'mission-briefing' && !state.canRevealMissions && now >= state.transitionAt) {
    return { ...state, canRevealMissions: true };
  }
  const showdownDue = state.triggerCount >= triggerBudget;
  if (showdownDue && !state.task && (state.screen === 'S07' || state.screen === 'drink')) {
    if (state.killTask) return state;
    return withChecks({ ...state, roleControls: undefined, screen: 'showdown-announcement', pendingDrink: state.drink, drink: undefined }, (state.sampleChecks ?? []).filter(check => check.kind !== 'mission'));
  }
  if (state.screen === 'S07' && now >= state.missionConfirmationAt) {
    const next = { ...state, missionConfirmationAt: undefined, discussion: { ...state.discussion, missionObserver: null },
      information: { ...state.information, missionConfirmed: true } };
    return sampleTrigger(next, now, randomInt);
  }
  if (state.screen === 'S07' && state.taskDueAt != null && now >= state.taskDueAt) {
    return { ...state, screen: 'task-event', taskDueAt: undefined, taskStartedAt: now, finishOrder: [],
      task: { key: 'birthday', stage: 'ready' } };
  }
  if (state.screen === 'S07' && !state.killTask && now >= state.voteDueAt) {
    const roster = sampleRoster(state).filter(member => member.id !== 'self' || !state.dead).map(({ id, name }) => ({ id, name, returned: false }));
    return { ...state, screen: 'night-vote', voteDueAt: undefined, voteStartedAt: now,
      vote: { id: 'sample-vote', selfId: 'self', canVote: !state.dead, candidates: state.dead ? [] : state.otherPlayers, endsAt: now + 120_000, roster } };
  }
  if (state.screen === 'night-vote' && state.vote.kind && state.vote.kind !== 'town') {
    if (!state.vote.canVote && now >= state.voteStartedAt + 2000) return sampleVerdict(state);
    return state;
  }
  if (state.screen === 'night-vote') {
    const vote = state.vote;
    const town = vote.kind === 'town';
    const roster = vote.roster.map((member, index) => member.id !== 'self' && !member.returned &&
      now >= state.voteStartedAt + index * (town ? 1000 : 2500) ? { ...member, returned: true } : member);
    if ((!town && now >= vote.endsAt) || roster.every(member => member.returned)) {
      const counts = new Map();
      const firstChoiceCount = state.split ? 4 : 5;
      for (const [index, member] of roster.entries()) {
        if (!member.returned) continue;
        let targetId;
        if (member.id === 'self') targetId = state.sampleVoteTarget;
        else if (town) targetId = index > 0 && index <= firstChoiceCount ? roster[0].id : roster[1].id;
        else targetId = index < 5 && index !== 0 ? roster[0].id : roster[(index + 1) % roster.length].id;
        counts.set(targetId, (counts.get(targetId) ?? 0) + 1);
      }
      const standings = roster.filter(member => counts.has(member.id))
        .map(member => ({ name: member.name, votes: counts.get(member.id) })).sort((a, b) => b.votes - a.votes);
      const eliminated = roster.find(member => counts.get(member.id) > roster.length / 2);
      const votedOut = eliminated?.id === 'self';
      if (town) {
        const { vote, voteStartedAt, sampleVoteTarget, split, ...rest } = state;
        return { ...rest, screen: 'reveal-waiting', dead: state.dead || votedOut, reveal: { id: 'town-results' },
          timing: revealTiming(now), sampleResult: eliminated ? 'VOTED OUT' : 'NO MAJORITY',
          sampleStandings: { standings, eliminatedName: eliminated?.name ?? null } };
      }
      const result = { ...state, screen: 'vote-results', vote: undefined, dead: state.dead || votedOut, votedOut, roleControls: votedOut ? undefined : state.roleControls,
        voteResult: { id: vote.id, standings, eliminatedName: eliminated?.name ?? null } };
      return eliminated ? sampleTrigger(result, now, randomInt) : result;
    }
    if (roster.some((member, index) => member !== vote.roster[index])) return { ...state, vote: { ...vote, roster } };
  }
  if (state.screen === 'task-event' || state.screen === 'task-waiting') {
    if (state.task.stage === 'waiting-drinks' && now >= state.transitionAt) {
      if (state.drinkVerificationAt != null || state.sampleChecks?.some(check => check.id === 'task-observed')) return state;
      return { ...state, screen: 'S07', task: undefined, transitionAt: undefined, voteDueAt: now + 5000 };
    }
    if (['ready', 'waiting'].includes(state.task.stage)) {
      const bots = [...state.otherPlayers].sort((a, b) => Number(a.name === 'Jordan') - Number(b.name === 'Jordan'));
      const due = bots.filter((bot, index) => now >= state.taskStartedAt + (index + 1) * 400 && !state.finishOrder.includes(bot.id));
      if (due.length) return sampleFinish(state, due.map(bot => bot.id));
    }
  }
  return state;
}

export function act(current, action, now, randomInt = max => Math.floor(Math.random() * max)) {
  const state = tick(current, now, randomInt);
  if (state.progression?.step === 'characters') return sampleCharacterAction(state, action, now);
  if (state.draft && action.type === 'save-draft' && action.gathering === state.draft.gathering) {
    return { ...state, draft: { ...state.draft, message: action.message.trim() } };
  }
  if (state.reveal) {
    const { id, choices } = state.reveal;
    if (action.revealId !== id) return state;
    const selected = choices?.find(choice => choice.id === action.answer);
    if (state.screen === 'reveal-input' && action.type === 'submit-answer' && selected) {
      const information = selected.result === 'COMPLETE' ? { ...state.information, missionConfirmed: true } : state.information;
      const spyGuess = state.progression.step !== 'spy-guesses' || action.answer === 'keep' ? state.spyGuess
        : action.answer === 'none' ? undefined : Number(action.answer);
      return { ...state, information, spyGuess, screen: 'reveal-waiting', reveal: { id }, timing: revealTiming(now + 1000),
        dead: state.dead || selected.result === 'DEAD', sampleResult: selected.result };
    }
    if (['reveal-result', 'vote-results'].includes(state.screen) && action.type === 'reveal-next') {
      return { ...state, screen: 'reveal-waiting', reveal: { id }, voteResult: undefined, nextAt: now + 1800 };
    }
    return state;
  }
  if (state.progression && state.screen === 'drink' && state.drink.id === action.drinkId
      && ['acknowledge-drink', 'pass-drink'].includes(action.type)) {
    return { ...state, screen: 'drink-waiting', drink: undefined, nextAt: now + 1800 };
  }
  if (state.screen === 'task-results' && action.type === 'acknowledge-task' && action.key === state.task.key) {
    return { ...state, screen: 'task-waiting', nextAt: now + 1800 };
  }
  if (action.type === 'showdown-continue' && state.screen === 'showdown-announcement' && action.step === 'announcement') {
    return { ...state, screen: 'showdown-instructions' };
  }
  if (action.type === 'showdown-continue' && state.screen === 'showdown-instructions' && action.step === 'instructions') {
    const reasons = [];
    if (state.dead) reasons.push(state.votedOut ? 'voted-out' : 'killed');
    if (!state.information.missionConfirmed) reasons.push('mission');
    if (state.sampleShowdown === 'out') reasons.push('spy');
    const bots = state.otherPlayers.slice(0, reasons.length ? 3 : 2);
    const circle = bots.map((p, index) => ({ ...p, team: index === 0 ? 'Outlaws' : 'Townsfolk' }));
    if (!reasons.length) circle.unshift({ id: 'self', name: state.player.name, team: state.information.team });
    if (state.sampleShowdown === 'team') circle.splice(1, 1);
    const guess = state.spyGuess ?? state.discussion?.spyGuess;
    const fixture = state.sampleShowdown && state.sampleShowdown !== 'walkthrough';
    const correct = fixture ? state.sampleShowdown !== 'out' : guess === 0;
    return { ...state, screen: 'showdown-eligibility', reasons, sampleCircle: circle,
      spyResult: fixture || guess != null ? { target: state.missions.spiesOn, correct } : null };
  }
  if (action.type === 'showdown-continue' && state.screen === 'showdown-eligibility' && action.step === 'eligibility') {
    if (state.sampleShowdown === 'team') return { ...state, screen: 'showdown-team', canChoose: true };
    if (state.sampleShowdown) return { ...state, screen: 'showdown-waiting', nextAt: now + 1800 };
    return sampleBallot(state, 'circle', now);
  }
  if (state.sampleShowdown && state.screen === 'showdown-team' && action.type === 'choose-final-team') {
    return { ...state, screen: 'showdown-waiting', nextAt: now + 1800,
      sampleCircle: state.sampleCircle.map(p => p.id === 'self' ? { ...p, team: action.team } : p) };
  }
  if (state.sampleShowdown && state.screen === 'showdown-end' && action.type === 'showdown-continue' && action.step === 'winner') {
    return sampleAchievements(state);
  }
  if (state.vote?.kind && state.vote.kind !== 'town' && action.type === 'cast-vote' && action.voteId === state.vote.id && state.vote.canVote
      && state.vote.candidates.some(p => p.id === action.targetId)) return sampleVerdict(state, action.targetId, now);
  if (state.voteResult?.kind && action.type === 'acknowledge-vote-result' && action.voteId === state.voteResult.id) {
    if (state.voteResult.kind === 'circle' && state.sampleContinue) return sampleBallot(state, 'eliminate', now);
    const circle = state.sampleCircle.filter(p => p.id !== state.sampleEliminated);
    return { ...state, screen: 'showdown-end', voteResult: undefined, outcome: { circle,
      winner: circle.some(p => p.team === 'Outlaws') ? 'Outlaws' : 'Townsfolk' } };
  }
  if (state.screen === 'vote-results' && action.type === 'acknowledge-vote-result' && action.voteId === state.voteResult.id) {
    return nextSampleDrink({ ...state, screen: 'S07', voteResult: undefined });
  }
  if (state.screen === 'night-vote' && action.type === 'cast-vote' && action.voteId === state.vote.id) {
    const vote = state.vote;
    if (!vote.canVote || state.sampleVoteTarget || !vote.candidates.some(member => member.id === action.targetId)) return state;
    const roster = vote.roster.map(member => member.id === vote.selfId ? { ...member, returned: true } : member);
    return tick({ ...state, sampleVoteTarget: action.targetId, vote: { ...vote, roster, ...(vote.kind === 'town' && { canVote: false }) } }, now, randomInt);
  }
  if (action.type === 'finish-kill' && state.killTask && action.taskId === state.killTask.id) {
    return { ...state, killTask: undefined };
  }
  if (action.type === 'join' && state.screen === 'S01') {
    const name = typeof action.name === 'string' ? action.name.trim() : '';
    if (!name || name.length > 120 || !Number.isFinite(action.drunkNumber) || action.drunkNumber < 0) return state;
    const information = state.legacy && canBeBarkeep(state.information.team, action.drinkingPlan)
      ? { ...state.information, role: 'The Barkeep' } : state.information;
    return { ...state, screen: 'game-info', information, player: { name, drunkNumber: action.drunkNumber, drinkingPlan: action.drinkingPlan ?? null } };
  }
  if (action.type === 'continue' && state.screen === 'game-info') return { ...state, screen: 'role-briefing' };
  if (action.type === 'reveal-role' && state.screen === 'role-briefing') return { ...state, screen: 'S02' };
  if (action.type === 'next' && state.screen === 'S02') return { ...state, screen: 'S03', canViewRole: true };
  if (action.type === 'arrive' && state.screen === 'S03' && !state.arrived) {
    return { ...state, screen: 'mission-briefing', arrived: true, canRevealMissions: false, transitionAt: now + 600 };
  }
  if (action.type === 'reveal-missions' && state.screen === 'mission-briefing' && state.canRevealMissions) {
    return { ...state, screen: 'S06', missions: { spiesOn: 'Bea' } };
  }
  if (action.type === 'finish-missions' && state.screen === 'S06') {
    if (!state.legacy) {
      const view = { ...state, screen: 'S07', progression: { gathering: 0, step: 'free-play' } };
      if (state.information.role === 'Socrates') view.draft = { gathering: 1, message: '' };
      if (state.information.team === 'Outlaws') view.killOrders = [{ target: 'Chad', promptKey: 'high-five' }];
      return view;
    }
    const sampleReport = { kind: 'mission', id: 'sample-mission', playerName: 'Jordan', mission: 'Give Sam a hug' };
    const roleControls = state.information.role === 'The Barkeep'
      ? { type: 'report-toast', sequence: 0, candidates: state.otherPlayers } : undefined;
    return withChecks({ ...state, roleControls, screen: 'S07', discussion: { missionObserver: null, spyGuess: null } }, [sampleReport]);
  }
  if (action.type === 'send-dispatch' && state.roleControls?.slotId === action.slotId && action.message?.trim()) {
    return { ...state, roleControls: undefined };
  }
  if (action.type === 'report-toast' && state.roleControls?.type === 'report-toast'
      && state.roleControls.sequence === action.sequence && state.otherPlayers.some(p => p.id === action.targetId)) {
    const confirmed = action.sequence + 1;
    return { ...state, roleControls: { ...state.roleControls, sequence: confirmed },
      information: { ...state.information, roleProgress: `Confirmed shared toasts: ${confirmed}.` } };
  }
  const check = state.observerChecks?.next;
  if (check && check.id === action.checkId && action.type === 'reject-check' && check.kind === 'mission') {
    return withChecks(state, state.sampleChecks.slice(1));
  }
  if (check && check.id === action.checkId && action.type === 'verify-check') {
    const next = withChecks(state, state.sampleChecks.slice(1));
    return check.kind === 'mission' ? sampleTrigger(next, now, randomInt) : next;
  }
  const ownDrink = state.pendingDrink ?? state.drink;
  if (action.type === 'report-drink' && ownDrink && action.drinkId === ownDrink.id) {
    const screen = state.screen === 'drink' ? (state.task ? 'task-event' : 'S07') : state.screen;
    // The solo preview simulates the other player's confirmation.
    return { ...state, screen, pendingDrink: undefined, drink: undefined, drinkVerificationAt: now + 500 };
  }
  if (state.screen === 'task-event' && action.key === state.task.key) {
    if (action.type === 'finish-task' && state.task.stage === 'ready') return sampleFinish(state, ['self']);
    if (action.type === 'choose-task-partner' && state.task.stage === 'partner' &&
        state.task.players.some(player => player.id === action.partnerId)) return sampleResults(state, action.partnerId);
    if (action.type === 'acknowledge-task' && state.task.stage === 'result') {
      return deliverDrinks({ ...state, task: { ...state.task, stage: 'waiting-drinks' }, transitionAt: now }, state.taskQueue);
    }
  }
  if (state.screen === 'S07' && state.discussion) {
    const details = state.discussion;
    if (action.type === 'report-death' && state.information.team === 'Townsfolk' && !state.dead) {
      return sampleTrigger({ ...state, dead: true }, now, randomInt);
    }
    if (action.type === 'report-mission' && !details.missionObserver && !state.information.missionConfirmed) {
      return { ...state, discussion: { ...details, missionObserver: 'Maya' }, missionConfirmationAt: now + 3000 };
    }
    if (action.type === 'guess-mission' && !state.dead && details.spyGuess === (action.previousGuess ?? null) &&
        Number.isInteger(action.missionIndex) && action.missionIndex >= 0 && action.missionIndex < missions.length) {
      const next = { ...state, discussion: { ...details, spyGuess: action.missionIndex } };
      return details.spyGuess == null ? sampleTrigger(next, now, randomInt) : next;
    }
  }
  return state;
}

function sampleBallot(state, kind, now) {
  const roster = state.sampleCircle.map(({ id, name }) => ({ id, name, returned: id !== 'self' }));
  const candidates = kind === 'circle' ? [
    { id: 'town', name: 'Everyone is Townsfolk' }, { id: 'outlaw', name: 'There’s an Outlaw' },
  ] : roster.filter(p => p.id !== 'self');
  return { ...state, screen: 'night-vote', voteStartedAt: now, voteResult: undefined,
    ...(state.sampleShowdown && { progression: { gathering: 3, step: 'showdown-ballots' } }),
    vote: { id: 'sample-' + kind, kind, roster, selfId: 'self', canVote: roster.some(p => p.id === 'self'), candidates } };
}

function sampleVerdict(state, target, now) {
  const result = sampleVoteResult(state, target);
  if (!state.sampleShowdown) return result;
  const { voteResult, ...rest } = result;
  return { ...rest, screen: 'reveal-waiting', reveal: { id: voteResult.id }, timing: revealTiming(now),
    sampleResult: voteResult.choices ? 'The circle has spoken' : 'VOTED OUT', sampleStandings: voteResult };
}

function sampleVoteResult(state, target) {
  const { id, kind, roster } = state.vote;
  if (kind === 'circle') {
    const choices = roster.map((p, index) => ({
      name: p.name, choice: (p.id === 'self' ? target === 'outlaw' : !state.vote.canVote && index === 0)
        ? 'There’s an Outlaw' : 'Everyone is Townsfolk',
    }));
    return { ...state, screen: 'vote-results', vote: undefined, voteResult: { id, kind, choices },
      sampleContinue: choices.some(p => p.choice === 'There’s an Outlaw') };
  }
  const out = roster.find(p => p.id === target) ?? roster[0];
  const other = roster.find(p => p.id !== out.id);
  return { ...state, screen: 'vote-results', vote: undefined, sampleEliminated: out.id,
    voteResult: { kind, id, eliminatedName: out.name, standings: [{ name: out.name, votes: 2 }, { name: other.name, votes: 1 }] } };
}

function sampleRoster(state) {
  return [
    { ...state.player, id: 'self', joined: true },
    ...state.otherPlayers.map(player => ({ ...player, joined: true, drunkNumber: 4, drinkingPlan: 'buzz' })),
  ];
}

function sampleFinish(state, ids) {
  const finishOrder = [...state.finishOrder, ...ids];
  const next = { ...state, finishOrder, task: { ...state.task, stage: finishOrder.includes('self') ? 'waiting' : 'ready' } };
  if (finishOrder.length < state.otherPlayers.length + 1) {
    return state.progression && next.task.stage === 'waiting' ? { ...next, screen: 'task-waiting' } : next;
  }
  if (needsTaskPartner(state.task.key, finishOrder.length)) {
    if (finishOrder.at(-1) === 'self') return { ...next, task: { ...next.task, stage: 'partner', players: state.otherPlayers } };
    return sampleResults(next, finishOrder[0]);
  }
  return sampleResults(next);
}

function sampleResults(state, partnerId) {
  const players = sampleRoster(state);
  const placements = taskPlacements(state.finishOrder, partnerId);
  if (state.progression) {
    return { ...state, screen: 'task-results', samplePlacements: placements,
      task: { key: state.task.key, stage: 'result', placements: publicTaskPlacements(placements, players) } };
  }
  const taskQueue = [];
  for (const { playerId, amount } of taskDrinkAssignments(placements, players)) {
    const recipient = players.find(player => player.id === playerId);
    if (playerId === 'self') taskQueue.unshift({ id: 'task-own', amount });
    else if (recipient.name === 'Jordan') taskQueue.push({ id: 'task-observed', playerName: recipient.name, amount });
  }
  return { ...state, task: { key: state.task.key, stage: 'result', placements: publicTaskPlacements(placements, players) }, taskQueue };
}

function withChecks(state, sampleChecks) {
  const observerChecks = sampleChecks.length ? { count: sampleChecks.length, next: sampleChecks[0] } : undefined;
  return { ...state, sampleChecks, observerChecks };
}

function nextSampleDrink(state) {
  if (!state.pendingDrinks?.length || state.drinkVerificationAt != null || state.drink || state.pendingDrink) return state;
  const [drink, ...pendingDrinks] = state.pendingDrinks;
  if (state.screen.startsWith('showdown-') || state.vote?.kind || state.voteResult?.kind) {
    return { ...state, pendingDrink: drink, pendingDrinks };
  }
  if (state.screen === 'S07' || (state.task?.stage === 'waiting-drinks' && state.pendingDrinks.some(item => item.id === 'task-own'))) {
    return { ...state, screen: 'drink', drink, pendingDrinks };
  }
  return state;
}

function deliverDrinks(state, drinks) {
  const checks = drinks.filter(drink => drink.playerName).map(drink => ({ ...drink, kind: 'drink' }));
  const next = withChecks(state, [...(state.sampleChecks ?? []), ...checks]);
  const drink = drinks.find(item => !item.playerName);
  if (!drink) return next;
  return nextSampleDrink({ ...next, pendingDrinks: [...(state.pendingDrinks ?? []), drink] });
}

function sampleTrigger(state, now, randomInt) {
  const players = sampleRoster(state);
  const observed = state.otherPlayers.find(player => player.name === 'Jordan');
  const triggerCount = (state.triggerCount ?? 0) + 1;
  const sampleQueue = drawEventDrinks(players, randomInt).flatMap(({ playerId, amount }) => {
    if (playerId === 'self') return [{ id: `sample-own-${triggerCount}`, amount }];
    // The simulated observed player reports their own assignment.
    if (playerId === observed.id) return [{ id: `sample-observed-${triggerCount}`, playerName: observed.name, amount }];
    return [];
  });
  const taskDueAt = triggerCount === triggerBudget - 1 ? now + 1500 : state.taskDueAt;
  let killTask = state.killTask;
  if (triggerCount === startingTriggers + 1 && state.information.team === 'Outlaws' && !state.dead) {
    const keys = Object.keys(killPrompts);
    killTask = { id: 'sample-kill', promptKey: keys[randomInt(keys.length)], target: 'Chad', endsAt: now + KILL_WINDOW_MS };
  }
  let roleControls = state.dead ? undefined : state.roleControls;
  if (!state.dead && state.information.role === 'Socrates' && [1, 3].includes(triggerCount - startingTriggers)) {
    roleControls = { type: 'send-dispatch', slotId: 'sample-dispatch-' + triggerCount };
  }
  return deliverDrinks({ ...state, triggerCount, taskDueAt, killTask, roleControls }, sampleQueue);
}

export function remainingSeconds(state, now) {
  const endsAt = state.killTask?.endsAt ?? state.vote?.endsAt;
  return endsAt == null ? 0 : Math.max(0, Math.ceil((endsAt - now) / 1000));
}
