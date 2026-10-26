import React, { useCallback, useEffect, useState } from 'react';
import * as api from './api';
import './App.css';

function HabitRow({ habit, allHabits, loggedToday, onLog, onUndo, onRename, onArchive, onMerge }) {
  const [renameValue, setRenameValue] = useState('');
  const [mergeSourceId, setMergeSourceId] = useState('');
  const otherHabits = allHabits.filter((h) => h.id !== habit.id);

  return (
    <div className="habit-row" data-testid={`habit-${habit.id}`}>
      <div className="habit-row__info">
        <div className="habit-row__title" data-testid={`title-${habit.id}`}>
          {habit.title}
        </div>
        <div className="habit-row__streak" data-testid={`streak-${habit.id}`}>
          Streak: {habit.streak}
        </div>
      </div>
      <div className="habit-row__actions">
        <input
          type="text"
          placeholder="Rename"
          value={renameValue}
          onChange={(e) => setRenameValue(e.target.value)}
          data-testid={`rename-input-${habit.id}`}
        />
        <button
          type="button"
          onClick={() => {
            if (renameValue.trim()) {
              onRename(habit.id, renameValue.trim());
              setRenameValue('');
            }
          }}
          data-testid={`rename-save-${habit.id}`}
        >
          Save
        </button>
        {loggedToday ? (
          <button type="button" onClick={() => onUndo(habit.id)} data-testid={`undo-${habit.id}`}>
            Undo Today
          </button>
        ) : (
          <button type="button" onClick={() => onLog(habit.id)} data-testid={`complete-${habit.id}`}>
            Complete Today
          </button>
        )}
        <button type="button" onClick={() => onArchive(habit.id)} data-testid={`archive-${habit.id}`}>
          Archive
        </button>
        {otherHabits.length > 0 && (
          <>
            <select
              value={mergeSourceId}
              onChange={(e) => setMergeSourceId(e.target.value)}
              data-testid={`merge-select-${habit.id}`}
            >
              <option value="">Merge from...</option>
              {otherHabits.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.title.length > 30 ? `${h.title.slice(0, 30)}…` : h.title}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                if (mergeSourceId) {
                  onMerge(habit.id, Number(mergeSourceId));
                  setMergeSourceId('');
                }
              }}
              data-testid={`merge-btn-${habit.id}`}
            >
              Merge
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function ArchivedHabitRow({ habit, onRestore }) {
  return (
    <div className="habit-row habit-row--archived" data-testid={`archived-habit-${habit.id}`}>
      <div className="habit-row__info">
        <div className="habit-row__title" data-testid={`archived-title-${habit.id}`}>
          {habit.title}
        </div>
      </div>
      <div className="habit-row__actions">
        <button type="button" onClick={() => onRestore(habit.id)} data-testid={`restore-${habit.id}`}>
          Restore
        </button>
      </div>
    </div>
  );
}

export default function App() {
  const [habits, setHabits] = useState([]);
  const [archivedHabits, setArchivedHabits] = useState([]);
  const [stats, setStats] = useState({ totalLogs: 0 });
  const [newTitle, setNewTitle] = useState('');
  const [error, setError] = useState('');

  const fetchHabits = useCallback(async () => {
    setHabits(await api.getHabits());
  }, []);
  const fetchStats = useCallback(async () => {
    setStats(await api.getStats());
  }, []);
  const fetchArchivedHabits = useCallback(async () => {
    setArchivedHabits(await api.getArchivedHabits());
  }, []);

  useEffect(() => {
    Promise.all([fetchHabits(), fetchStats(), fetchArchivedHabits()]).catch((e) => setError(e.message));
  }, [fetchHabits, fetchStats, fetchArchivedHabits]);

  async function handleAddHabit(e) {
    e.preventDefault();
    setError('');
    const title = newTitle.trim();
    if (!title) return;
    try {
      await api.createHabit(title);
      setNewTitle('');
      await fetchHabits();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleLog(id) {
    setError('');
    try {
      await api.logHabit(id, new Date().toISOString());
      // Completing a habit changes both its own streak and the lifetime
      // total, so both views are refreshed together.
      await Promise.all([fetchHabits(), fetchStats()]);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleUndo(id) {
    setError('');
    const todayStr = new Date().toISOString().split('T')[0];
    try {
      await api.undoLog(id, todayStr);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleRename(id, title) {
    setError('');
    try {
      await api.renameHabit(id, title);
      await fetchHabits();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleArchive(id) {
    setError('');
    try {
      await api.archiveHabit(id);
      await Promise.all([fetchHabits(), fetchStats(), fetchArchivedHabits()]);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleRestore(id) {
    setError('');
    try {
      await api.restoreHabit(id);
      await Promise.all([fetchHabits(), fetchArchivedHabits()]);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleMerge(targetId, sourceId) {
    setError('');
    try {
      await api.mergeHabits(targetId, sourceId);
      // Merging changes the target's log history and archives the
      // source, so both the active list and the lifetime stat refresh
      // together.
      await Promise.all([fetchHabits(), fetchStats(), fetchArchivedHabits()]);
    } catch (err) {
      setError(err.message);
    }
  }

  const todayStr = new Date().toISOString().split('T')[0];

  return (
    <div className="app">
      <div className="sidebar">
        <h1>HabitFlow</h1>
        <h2>
          Total Completions: <span data-testid="global-stats">{stats.totalLogs}</span>
        </h2>
        {error && (
          <div className="banner banner--error" data-testid="error-banner">
            {error}
          </div>
        )}
        <form className="add-habit-form" data-testid="add-habit-form" onSubmit={handleAddHabit}>
          <input
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="New habit"
            data-testid="new-habit-input"
          />
          <button type="submit">Add</button>
        </form>
      </div>
      <div className="main-content" data-testid="habit-list">
        {habits.map((h) => {
          const loggedToday = h.logs.some((l) => l.date.startsWith(todayStr));
          return (
            <HabitRow
              key={h.id}
              habit={h}
              allHabits={habits}
              loggedToday={loggedToday}
              onLog={handleLog}
              onUndo={handleUndo}
              onRename={handleRename}
              onArchive={handleArchive}
              onMerge={handleMerge}
            />
          );
        })}
        {archivedHabits.length > 0 && (
          <div className="archived-section" data-testid="archived-list">
            <h3>Archived Habits</h3>
            {archivedHabits.map((h) => (
              <ArchivedHabitRow key={h.id} habit={h} onRestore={handleRestore} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
