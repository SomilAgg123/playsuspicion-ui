import { missions } from './missions.js';

const beat = 1000;

export function revealTiming(now) {
  // Leave a full session poll plus network headroom before the first beat.
  const countdownAt = now + 1600;
  const cueAt = countdownAt + 3 * beat;
  return { countdownAt, cueAt, resultAt: cueAt + 2500 };
}

export function validTiming({ countdownAt, cueAt, resultAt }) {
  return Number.isFinite(countdownAt) && cueAt === countdownAt + 3 * beat
    && Number.isFinite(resultAt) && resultAt > cueAt;
}

// A delayed or resumed phone joins the current beat. Only a server response
// can replace the cue with a result.
export function revealFrame({ countdownAt, cueAt }, now) {
  if (now < countdownAt) return { screen: 'reveal-waiting', until: countdownAt };
  if (now < cueAt) {
    const count = Math.ceil((cueAt - now) / beat);
    return { screen: 'reveal-countdown', count, until: cueAt - (count - 1) * beat };
  }
  return { screen: 'reveal-cue' };
}

function yesNo(question, yes, no) {
  return { question, choices: [
    { id: 'yes', label: 'Yes', result: yes },
    { id: 'no', label: 'No', result: no },
  ] };
}

export function collectiveQuestion(step, { dead, spiesOn, spyGuess, missionConfirmed, hasMission }) {
  switch (step) {
    case 'deaths':
      return dead ? { result: 'DEAD' } : yesNo('Were you killed?', 'DEAD', 'ALIVE');
    case 'spy-guesses': {
      if (!spiesOn || dead) return { result: spyGuess == null ? 'NO GUESS' : 'GUESSED' };
      const choices = missions.map((mission, index) => ({
        id: String(index), label: mission('someone'), result: 'GUESSED',
      }));
      if (spyGuess != null) {
        const [saved] = choices.splice(spyGuess, 1);
        choices.unshift({ ...saved, id: 'keep' });
      }
      choices.push({ id: 'none', label: 'No guess', result: 'NO GUESS' });
      return { question: `What’s ${spiesOn}’s secret mission?`, choices };
    }
    case 'mission-reports':
      if (missionConfirmed) return { result: 'COMPLETE' };
      if (!hasMission) return { result: 'INCOMPLETE' };
      return yesNo('Did you complete your secret mission?', 'COMPLETE', 'INCOMPLETE');
  }
}
