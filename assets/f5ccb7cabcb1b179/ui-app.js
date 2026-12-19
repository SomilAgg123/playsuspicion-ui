import { applyTheme, createIntro, formatTime, createScreenRenderer, createNavigation } from './screens.js';
import { act, tick, callGathering, sampleHostCommand, createScenario, createCharacterScenario, createRevealScenario, createVoteScenario, createShowdownScenario, acceptsPassword, remainingSeconds } from './scenario.js';

applyTheme();
const app = document.getElementById('app');
const intro = createIntro();
const sessionKey = 'suspicion-ui-unlocked';
let savedEntry;
try { savedEntry = sessionStorage.getItem(sessionKey); } catch {}
const params = new URLSearchParams(location.search);
const revealFixtures = new Map([
  ['1', ['deaths']], ['spy', ['spy-guesses']], ['saved', ['spy-guesses', 0]], ['mission', ['mission-reports']],
]);
const requestedTeam = params.get('team');
const initialTeam = requestedTeam ?? savedEntry;
let state = {
  screen: 'S00', sampleTeam: initialTeam === 'townsfolk' ? 'townsfolk' : 'outlaws',
  unlocked: ['yes', 'outlaws', 'townsfolk'].includes(savedEntry),
};
const navigation = createNavigation();
const renderPlayer = createScreenRenderer(app, dispatch);

const host = document.createElement('button');
host.className = 'game-button game-button--secondary';
host.addEventListener('click', () => {
  state = callGathering(state, performance.now());
  render();
});

function render() {
  const { sampleChecks, taskQueue, finishOrder, ...view } = state;
  if (view.progression && view.vote && !view.vote.canVote) {
    delete view.missions;
    delete view.canViewRole;
  }
  const current = intro.view(navigation.view(view));
  renderPlayer(current, remainingSeconds(state, performance.now()));
  const command = params.get('walkthrough') === '1' && !current.page && sampleHostCommand(state);
  if (command) {
    host.textContent = command;
    app.querySelector('.screen-content').append(host);
  } else host.remove();
}

function dispatch(action) {
  if (state.screen === 'S01' && intro.advance(action.type)) {
    render();
    return;
  }
  const focus = navigation.navigate(action.type, state);
  if (focus) {
    state = tick(state, performance.now());
    render();
    window.scrollTo(0, 0);
    app.querySelector(focus)?.focus();
    return;
  }
  if (state.screen === 'S00') {
    if (action.type !== 'unlock') return;
    if (!state.unlocked && !acceptsPassword(action.password)) {
      const input = app.querySelector('input[name="password"]');
      input.setAttribute('aria-invalid', 'true');
      app.querySelector('.game-dialog').showModal();
      return;
    }
    try { sessionStorage.setItem(sessionKey, action.team); } catch {}
    const fixture = revealFixtures.get(params.get('reveal'));
    state = createShowdownScenario(action.team, params.get('showdown')) ?? createVoteScenario(action.team, params.get('vote'), performance.now()) ?? createCharacterScenario(params.get('character')) ?? (fixture
      ? createRevealScenario(action.team, ...fixture)
      : createScenario(action.team, { legacy: params.get('legacy') === '1' }));
  } else {
    if (action.type === 'join' && state.otherPlayers.some(player => player.name.toLowerCase() === action.name.toLowerCase())) return 'NAME_TAKEN';
    const next = act(state, action, performance.now());
    if (next === state) return false;
    state = next;
  }
  render();
  return state;
}

render();
setInterval(() => {
  const now = performance.now();
  const next = tick(state, now);
  if (next !== state) { state = next; render(); }
  const timer = app.querySelector('[role="timer"]');
  if (timer) timer.textContent = formatTime(remainingSeconds(state, now));
}, 100);
