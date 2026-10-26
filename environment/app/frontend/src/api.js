// In development, requests are forwarded to the backend via the "proxy"
// entry in package.json, so relative paths reach it correctly regardless
// of whether the page itself is being viewed through a host/port the
// browser can otherwise reach directly (e.g. a preview environment that
// only exposes the frontend's own origin). REACT_APP_API_BASE remains
// available as an explicit override for anyone who does need to point at
// a different backend origin.
const API_BASE = process.env.REACT_APP_API_BASE || '';

async function request(path, options) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options
  });

  const contentType = res.headers.get('content-type') || '';
  let data = null;
  if (contentType.includes('application/json')) {
    data = await res.json().catch(() => null);
  }

  if (!res.ok || data === null) {
    const message = (data && data.error) || `Request to ${path} failed with ${res.status}`;
    throw new Error(message);
  }
  return data;
}

export function getHabits() {
  return request('/api/habits');
}

export function getStats() {
  return request('/api/stats');
}

export function createHabit(title) {
  return request('/api/habits', { method: 'POST', body: JSON.stringify({ title }) });
}

export function renameHabit(id, title) {
  return request(`/api/habits/${id}`, { method: 'PUT', body: JSON.stringify({ title }) });
}

export function logHabit(id, date) {
  return request(`/api/habits/${id}/log`, { method: 'POST', body: JSON.stringify({ date }) });
}

export function undoLog(id, dateStr) {
  return request(`/api/habits/${id}/log/${dateStr}`, { method: 'DELETE' });
}

export function archiveHabit(id) {
  return request(`/api/habits/${id}`, { method: 'DELETE' });
}

export function getArchivedHabits() {
  return request('/api/habits/archived');
}

export function restoreHabit(id) {
  return request(`/api/habits/${id}/restore`, { method: 'POST' });
}

export function mergeHabits(targetId, sourceId) {
  return request(`/api/habits/${targetId}/merge`, { method: 'POST', body: JSON.stringify({ sourceId }) });
}
