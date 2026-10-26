// Pure streak-calculation logic, kept separate from data storage so the
// date math can be reasoned about (and tested) independently of how
// habits are persisted.

function dateOnly(isoString) {
  return isoString.split('T')[0];
}

/**
 * Compute a habit's current streak from its log history.
 *
 * Logs are compared by calendar date (not by raw millisecond gaps), so two
 * logs on consecutive calendar days always extend the streak, regardless
 * of what time of day each one happened -- a 7am log yesterday and a 9am
 * log today are one calendar day apart, not "26 hours apart."
 *
 * A streak that hasn't been extended today is only considered broken once
 * an entire day has passed with no log -- the current day always gets
 * until it ends to be completed before the streak resets.
 */
function computeStreak(habit, asOfDate) {
  const sortedLogs = [...habit.logs].sort((a, b) => new Date(a.date) - new Date(b.date));
  if (sortedLogs.length === 0) {
    return 0;
  }

  let streak = 1;
  let lastTimestamp = new Date(sortedLogs[0].date).getTime();
  for (let i = 1; i < sortedLogs.length; i++) {
    const currTimestamp = new Date(sortedLogs[i].date).getTime();
    const gap = currTimestamp - lastTimestamp;
    streak = gap <= 86400000 ? streak + 1 : 1;
    lastTimestamp = currTimestamp;
  }

  const lastDate = dateOnly(sortedLogs[sortedLogs.length - 1].date);
  const today = dateOnly(asOfDate.toISOString());

  if (lastDate !== today) {
    return 0;
  }
  return streak;
}

module.exports = { dateOnly, computeStreak };
