const express = require('express');
const cors = require('cors');
const store = require('./store');

const app = express();
app.use(cors());
app.use(express.json());

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.get('/api/habits', (req, res) => {
  res.json(store.listActiveHabitsWithStreaks(new Date()));
});

app.get('/api/habits/archived', (req, res) => {
  res.json(store.listArchivedHabits());
});

app.get('/api/stats', (req, res) => {
  res.json({ totalLogs: store.getLifetimeTotalLogs() });
});

app.post('/api/habits', (req, res) => {
  const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
  if (!title) {
    return res.status(400).json({ error: 'title is required' });
  }
  res.status(201).json(store.createHabit(title));
});

app.put('/api/habits/:id', (req, res) => {
  const id = req.params.id;
  const habit = store.findHabit(id);
  if (!habit) {
    return res.status(404).json({ error: `no habit with id ${id}` });
  }
  const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
  if (!title) {
    return res.status(400).json({ error: 'title is required' });
  }
  res.json(store.renameHabit(habit, title));
});

app.post('/api/habits/:id/log', (req, res) => {
  const id = Number(req.params.id);
  const habit = store.findHabit(id);
  if (!habit) {
    return res.status(404).json({ error: `no habit with id ${id}` });
  }
  const date = req.body.date;
  if (typeof date !== 'string' || Number.isNaN(Date.parse(date))) {
    return res.status(400).json({ error: 'a valid date is required' });
  }
  res.status(201).json(store.logCompletion(habit, date));
});

app.delete('/api/habits/:id/log/:date', (req, res) => {
  const id = Number(req.params.id);
  const habit = store.findHabit(id);
  if (!habit) {
    return res.status(404).json({ error: `no habit with id ${id}` });
  }
  res.status(200).json(store.undoCompletion(habit, req.params.date));
});

app.delete('/api/habits/:id', (req, res) => {
  const id = Number(req.params.id);
  const habit = store.findHabit(id);
  if (!habit) {
    return res.status(404).json({ error: `no habit with id ${id}` });
  }
  store.archiveHabit(habit);
  res.status(200).json({ archived: true, id });
});

app.post('/api/habits/:id/restore', (req, res) => {
  const id = Number(req.params.id);
  const habit = store.findHabit(id);
  if (!habit) {
    return res.status(404).json({ error: `no habit with id ${id}` });
  }
  res.status(200).json(store.restoreHabit(habit));
});

app.post('/api/habits/:targetId/merge', (req, res) => {
  const targetId = Number(req.params.targetId);
  const sourceId = Number(req.body.sourceId);
  const target = store.findHabit(targetId);
  const source = store.findHabit(sourceId);
  if (!target || !source) {
    return res.status(404).json({ error: 'both habits must exist' });
  }
  if (target.id === source.id) {
    return res.status(400).json({ error: 'a habit cannot be merged into itself' });
  }
  res.status(200).json(store.mergeHabits(target, source));
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`HabitFlow backend listening on port ${PORT}`);
});

module.exports = app;
