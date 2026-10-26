// In-memory data store and CRUD/domain logic. Kept intentionally simple
// since the app only needs to survive a single server process lifetime
// for this exercise. Streak math itself lives in streaks.js.
const { dateOnly, computeStreak } = require('./streaks');

let habits = [];
let nextHabitId = 1;

function findHabit(id) {
  return habits.find((h) => h.id === id) || null;
}

/**
 * Whether `title` is already in use by an active (non-archived) habit
 * other than `excludeId`. Excluding the habit's own id matters for
 * renames and restores: saving a habit under a name that only collides
 * with its own prior record must not be treated as a collision.
 */
function isNameTakenByAnotherActiveHabit(title, excludeId) {
  return habits.some((h) => h.id !== excludeId && !h.archived && h.title.toLowerCase() === title.toLowerCase());
}

function listActiveHabitsWithStreaks(asOfDate) {
  return habits.filter((h) => !h.archived).map((h) => ({ ...h, streak: computeStreak(h, asOfDate) }));
}

function listArchivedHabits() {
  return habits.filter((h) => h.archived);
}

function getLifetimeTotalLogs() {
  return habits.reduce((sum, h) => sum + h.logs.length, 0);
}

function createHabit(title) {
  const habit = { id: nextHabitId++, title, archived: false, mergedInto: null, logs: [] };
  habits.push(habit);
  return habit;
}

function renameHabit(habit, title) {
  habit.title = title;
  return habit;
}

function logCompletion(habit, date) {
  habit.logs.push({ date });
  return habit;
}

function undoCompletion(habit, dateStr) {
  habit.logs = habit.logs.filter((l) => dateOnly(l.date) !== dateStr);
  return habit;
}

function archiveHabit(habit) {
  habit.archived = true;
  return habit;
}

/**
 * Restore an archived habit. A habit that was merged into another one is
 * a different kind of archived than a plain archive -- its history now
 * lives (at least in part) on the habit it was merged into, so bringing
 * it back independently would double-represent the same completions
 * across two active habits. Only a plain archive can be undone this way.
 */
function restoreHabit(habit) {
  habit.archived = false;
  return habit;
}

function canRestoreHabit(habit) {
  return habit.mergedInto == null;
}

/**
 * Merge a duplicate habit's history into another one, then archive the
 * duplicate. Only one completion counts per calendar day, so a day that's
 * logged on both habits must not become two log entries on the merged
 * habit -- that would silently inflate the lifetime completion total and
 * misrepresent how many days were actually completed.
 */
function mergeHabits(target, source) {
  source.logs.forEach((log) => {
    target.logs.push(log);
  });
  source.archived = true;
  source.mergedInto = target.id;
  return target;
}

function reset() {
  habits = [];
  nextHabitId = 1;
}

module.exports = {
  dateOnly,
  findHabit,
  computeStreak,
  isNameTakenByAnotherActiveHabit,
  listActiveHabitsWithStreaks,
  listArchivedHabits,
  getLifetimeTotalLogs,
  createHabit,
  renameHabit,
  logCompletion,
  undoCompletion,
  archiveHabit,
  restoreHabit,
  canRestoreHabit,
  mergeHabits,
  reset
};
