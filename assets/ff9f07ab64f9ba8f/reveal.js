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
