const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const FRONTEND = process.env.FRONTEND_URL || 'http://localhost:3000';
const BACKEND = process.env.BACKEND_URL || 'http://localhost:5000';

const ARTIFACTS = process.env.ARTIFACTS_DIR || '/logs/artifacts';
try {
  fs.mkdirSync(ARTIFACTS, { recursive: true });
} catch (e) {
  void e;
}

function writeJson(name, data) {
  try {
    fs.writeFileSync(path.join(ARTIFACTS, name), JSON.stringify(data, null, 2));
  } catch (e) {
    void e;
  }
}

function uniqueId(tag) {
  return `qa.${tag}.${Date.now()}.${Math.floor(Math.random() * 1e6)}`;
}

async function createHabit(request, title) {
  const resp = await request.post(`${BACKEND}/api/habits`, { data: { title } });
  expect(resp.ok(), `creating habit "${title}" should succeed`).toBeTruthy();
  return resp.json();
}

function isoAt(daysAgo, hour) {
  const d = new Date(Date.now() - daysAgo * 86400000);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString();
}

test('[F2P][D1] a streak continues across calendar days even if the logs are more than 24 hours apart', async ({
  request
}) => {
  const habit = await createHabit(request, uniqueId('d1-jog'));

  // Yesterday at 7am, today at 9am -- 26 hours apart, but calendar-consecutive.
  await request.post(`${BACKEND}/api/habits/${habit.id}/log`, { data: { date: isoAt(1, 7) } });
  await request.post(`${BACKEND}/api/habits/${habit.id}/log`, { data: { date: isoAt(0, 9) } });

  const habits = await (await request.get(`${BACKEND}/api/habits`)).json();
  const found = habits.find((h) => h.id === habit.id);
  writeJson('d1_habit.json', found);

  expect(
    found.streak,
    'two logs on consecutive calendar days must extend the streak, regardless of what time of day each happened'
  ).toBe(2);
});

test('[P2P] logs more than one calendar day apart still correctly reset the streak', async ({ request }) => {
  const habit = await createHabit(request, uniqueId('d1-edge'));

  // Three days ago, then today -- a genuine gap, not consecutive.
  await request.post(`${BACKEND}/api/habits/${habit.id}/log`, { data: { date: isoAt(3, 8) } });
  await request.post(`${BACKEND}/api/habits/${habit.id}/log`, { data: { date: isoAt(0, 8) } });

  const habits = await (await request.get(`${BACKEND}/api/habits`)).json();
  const found = habits.find((h) => h.id === habit.id);

  expect(found.streak, 'a genuine multi-day gap must still reset the streak to 1, not incorrectly extend it').toBe(1);
});

test('[F2P][D1] a four-day consecutive streak counts correctly, and an earlier isolated day does not inflate it', async ({
  request
}) => {
  const habit = await createHabit(request, uniqueId('d1-longrun'));

  // Four genuinely consecutive calendar days: 3 days ago through today.
  await request.post(`${BACKEND}/api/habits/${habit.id}/log`, { data: { date: isoAt(3, 6) } });
  await request.post(`${BACKEND}/api/habits/${habit.id}/log`, { data: { date: isoAt(2, 22) } });
  await request.post(`${BACKEND}/api/habits/${habit.id}/log`, { data: { date: isoAt(1, 6) } });
  await request.post(`${BACKEND}/api/habits/${habit.id}/log`, { data: { date: isoAt(0, 6) } });

  const afterFour = await (await request.get(`${BACKEND}/api/habits`)).json();
  const foundFour = afterFour.find((h) => h.id === habit.id);
  writeJson('d1_longrun_four.json', foundFour);
  expect(
    foundFour.streak,
    'four genuinely consecutive calendar days must count as a streak of 4, not just detect the most recent pair'
  ).toBe(4);

  const habit2 = await createHabit(request, uniqueId('d1-gapmid'));

  // One isolated log far enough back to be its own broken run, then a
  // gap, then a genuine four-day consecutive run ending today. The
  // reported streak must reflect only the current unbroken run (4), not
  // the total number of distinct days logged (5) -- an implementation
  // that only checks whether the two most recent dates are consecutive,
  // without tracking whether an earlier day belongs to the same run,
  // would wrongly report 5 here.
  await request.post(`${BACKEND}/api/habits/${habit2.id}/log`, { data: { date: isoAt(8, 6) } });
  await request.post(`${BACKEND}/api/habits/${habit2.id}/log`, { data: { date: isoAt(3, 6) } });
  await request.post(`${BACKEND}/api/habits/${habit2.id}/log`, { data: { date: isoAt(2, 6) } });
  await request.post(`${BACKEND}/api/habits/${habit2.id}/log`, { data: { date: isoAt(1, 6) } });
  await request.post(`${BACKEND}/api/habits/${habit2.id}/log`, { data: { date: isoAt(0, 6) } });

  const afterGap = await (await request.get(`${BACKEND}/api/habits`)).json();
  const foundGap = afterGap.find((h) => h.id === habit2.id);
  writeJson('d1_gapmid.json', foundGap);
  expect(
    foundGap.streak,
    'the streak must reflect only the current unbroken run of days, not the total count of all days ever logged'
  ).toBe(4);
});

test('[F2P][D2] archiving a habit stops its history from inflating the lifetime completion total', async ({
  request
}) => {
  const before = await (await request.get(`${BACKEND}/api/stats`)).json();

  const habit = await createHabit(request, uniqueId('d2-soda'));
  await request.post(`${BACKEND}/api/habits/${habit.id}/log`, { data: { date: new Date().toISOString() } });

  const afterLog = await (await request.get(`${BACKEND}/api/stats`)).json();
  expect(
    afterLog.totalLogs - before.totalLogs,
    'logging a habit should increase the lifetime total by exactly one'
  ).toBe(1);

  const archiveResp = await request.delete(`${BACKEND}/api/habits/${habit.id}`);
  expect(archiveResp.ok(), 'archiving the habit should succeed').toBeTruthy();

  const afterArchive = await (await request.get(`${BACKEND}/api/stats`)).json();
  writeJson('d2_stats.json', { before, afterLog, afterArchive });

  expect(
    afterArchive.totalLogs,
    'archiving a habit must remove its logs from the lifetime total, not just from the visible list'
  ).toBe(before.totalLogs);
});

test('[F2P][D3] undoing a completion updates the button back to "Complete Today" without a page reload', async ({
  page,
  request
}) => {
  const habit = await createHabit(request, uniqueId('d3-read'));
  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  await page.reload({ waitUntil: 'domcontentloaded' });

  await page.getByTestId(`complete-${habit.id}`).click();
  await expect(page.getByTestId(`undo-${habit.id}`)).toBeVisible();

  await page.getByTestId(`undo-${habit.id}`).click();

  await expect(
    page.getByTestId(`complete-${habit.id}`),
    'after undoing today\u2019s completion, the button must revert to "Complete Today" without a manual reload'
  ).toBeVisible({ timeout: 8000 });
});

test('[F2P][D4] renaming a habit actually saves the new title', async ({ page, request }) => {
  const habit = await createHabit(request, uniqueId('d4-old-name'));
  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  await page.reload({ waitUntil: 'domcontentloaded' });

  const newTitle = uniqueId('d4-new-name');
  await page.getByTestId(`rename-input-${habit.id}`).fill(newTitle);
  await page.getByTestId(`rename-save-${habit.id}`).click();

  await expect(
    page.getByTestId(`title-${habit.id}`),
    'clicking Save on a rename must actually update the habit\u2019s title'
  ).toHaveText(newTitle, { timeout: 8000 });
});

test('[F2P][D5] rapidly double-clicking "Complete Today" only logs one completion for the day', async ({
  page,
  request
}) => {
  const habit = await createHabit(request, uniqueId('d5-race'));
  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  await page.reload({ waitUntil: 'domcontentloaded' });

  const testId = `complete-${habit.id}`;
  await expect(page.getByTestId(testId)).toBeVisible();

  // Dispatch two clicks back-to-back inside the page's own JS turn, before
  // either handler has had a chance to await anything -- two separate
  // locator.click() calls can get serialized by Playwright's own
  // actionability waiting and land after the button has already flipped
  // to "Undo Today", which would pass vacuously either way.
  await page.evaluate((tid) => {
    const btn = document.querySelector(`[data-testid="${tid}"]`);
    btn.click();
    btn.click();
  }, testId);

  await page.waitForTimeout(1000);

  const habits = await (await request.get(`${BACKEND}/api/habits`)).json();
  const found = habits.find((h) => h.id === habit.id);
  writeJson('d5_habit.json', found);

  expect(found.logs.length, 'a rapid double-click on "Complete Today" must not log the same day twice').toBe(1);
  expect(found.streak, 'a duplicate same-day log must not inflate the streak').toBe(1);
});

test('[F2P][D6] a long habit title wraps onto additional lines instead of being visually clipped', async ({
  page,
  request
}) => {
  const habit = await createHabit(
    request,
    `${uniqueId('d6')} Spend ten minutes meditating before bed every single night`
  );
  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  await page.reload({ waitUntil: 'domcontentloaded' });

  const titleLocator = page.getByTestId(`title-${habit.id}`);
  await expect(titleLocator).toBeVisible();

  // CSS text-overflow:ellipsis leaves the underlying text node fully
  // intact -- only the visual rendering is cut off -- so checking text
  // content would pass even on the broken version. Compare scrollWidth
  // (the content's real rendered width) to clientWidth (the visible box)
  // instead: if content needs more room than the box provides, it's being
  // visually truncated regardless of what the DOM text says.
  const widths = await titleLocator.evaluate((el) => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }));
  writeJson('d6_title_widths.json', widths);

  expect(
    widths.scrollWidth,
    'a long habit title must wrap onto additional lines, not be visually clipped by its own box'
  ).toBeLessThanOrEqual(widths.clientWidth + 1);
});

test('[F2P][D7] a streak holds steady until the day actually ends, not the moment a new day begins', async ({
  request
}) => {
  const habit = await createHabit(request, uniqueId('d7-streak'));

  // Log yesterday only. As of "now" (today), the streak should still be
  // considered alive -- the user gets until today ends to keep it going.
  await request.post(`${BACKEND}/api/habits/${habit.id}/log`, { data: { date: isoAt(1, 8) } });

  const habits = await (await request.get(`${BACKEND}/api/habits`)).json();
  const found = habits.find((h) => h.id === habit.id);
  writeJson('d7_habit.json', found);

  expect(
    found.streak,
    'a streak from a habit logged yesterday must not reset to 0 before today has actually ended'
  ).toBe(1);
});

test('[P2P] a newly created habit appears on the dashboard with a streak of 0', async ({ page }) => {
  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  const uniqueTitle = uniqueId('p2p-new-habit');

  await page.getByTestId('new-habit-input').fill(uniqueTitle);
  await page.getByTestId('add-habit-form').locator('button[type="submit"]').click();

  await expect(page.getByTestId('habit-list'), 'a newly created habit should appear in the habit list').toContainText(
    uniqueTitle
  );
});

test('[P2P] logging a habit for the first time gives it a streak of exactly 1', async ({ request }) => {
  const habit = await createHabit(request, uniqueId('p2p-first-log'));

  const resp = await request.post(`${BACKEND}/api/habits/${habit.id}/log`, { data: { date: new Date().toISOString() } });
  expect(resp.ok(), 'logging a habit for the first time should succeed').toBeTruthy();

  const habits = await (await request.get(`${BACKEND}/api/habits`)).json();
  const found = habits.find((h) => h.id === habit.id);

  expect(found.streak, 'a habit\u2019s very first log should give it a streak of exactly 1').toBe(1);
});

test('[F2P][D8] a habit cannot be logged for a date that hasn\'t happened yet', async ({ request }) => {
  const habit = await createHabit(request, uniqueId('d8-future'));

  const tomorrow = new Date(Date.now() + 86400000).toISOString();
  const resp = await request.post(`${BACKEND}/api/habits/${habit.id}/log`, { data: { date: tomorrow } });
  writeJson('d8_future_log_status.json', { status: resp.status() });

  expect(resp.ok(), 'logging a habit for a future date must be rejected, not accepted').toBeFalsy();

  const habits = await (await request.get(`${BACKEND}/api/habits`)).json();
  const found = habits.find((h) => h.id === habit.id);
  expect(found.logs.length, 'a rejected future-dated log must not actually be recorded').toBe(0);
});

test('[P2P] logging for today still works normally once a future date has been rejected', async ({ request }) => {
  const habit = await createHabit(request, uniqueId('d8-today-still-ok'));

  const tomorrow = new Date(Date.now() + 86400000).toISOString();
  await request.post(`${BACKEND}/api/habits/${habit.id}/log`, { data: { date: tomorrow } });

  const todayResp = await request.post(`${BACKEND}/api/habits/${habit.id}/log`, { data: { date: new Date().toISOString() } });
  expect(
    todayResp.ok(),
    'rejecting a future-dated log must not somehow also block a legitimate log for today'
  ).toBeTruthy();
});

test('[F2P][D9] only today\'s completion can be undone, not older history', async ({ request }) => {
  const habit = await createHabit(request, uniqueId('d9-old-history'));

  // Log a genuine historical date -- three days ago, not today.
  const threeDaysAgo = new Date(Date.now() - 3 * 86400000).toISOString();
  const threeDaysAgoDate = threeDaysAgo.split('T')[0];
  await request.post(`${BACKEND}/api/habits/${habit.id}/log`, { data: { date: threeDaysAgo } });

  const undoResp = await request.delete(`${BACKEND}/api/habits/${habit.id}/log/${threeDaysAgoDate}`);
  writeJson('d9_old_undo_status.json', { status: undoResp.status() });

  expect(undoResp.ok(), 'undoing a completion from several days ago must be rejected, not allowed').toBeFalsy();

  const habits = await (await request.get(`${BACKEND}/api/habits`)).json();
  const found = habits.find((h) => h.id === habit.id);
  expect(
    found.logs.length,
    'a rejected undo attempt must not actually remove the historical log'
  ).toBe(1);
});

test('[P2P] undoing today\'s own completion still works', async ({ request }) => {
  const habit = await createHabit(request, uniqueId('d9-today-undo-ok'));
  const todayStr = new Date().toISOString().split('T')[0];

  await request.post(`${BACKEND}/api/habits/${habit.id}/log`, { data: { date: new Date().toISOString() } });

  const undoResp = await request.delete(`${BACKEND}/api/habits/${habit.id}/log/${todayStr}`);
  expect(undoResp.ok(), 'undoing today\u2019s own completion must still succeed').toBeTruthy();

  const habits = await (await request.get(`${BACKEND}/api/habits`)).json();
  const found = habits.find((h) => h.id === habit.id);
  expect(found.logs.length, 'today\u2019s completion should actually be removed').toBe(0);
});

test('[F2P][D10] creating a habit with the same name as an active habit is rejected', async ({ request }) => {
  const uniqueTitle = uniqueId('d10-dup-active');
  await createHabit(request, uniqueTitle);

  const dupResp = await request.post(`${BACKEND}/api/habits`, { data: { title: uniqueTitle } });
  writeJson('d10_dup_status.json', { status: dupResp.status() });

  expect(
    dupResp.ok(),
    'creating a second habit with the same name as one already being tracked must be rejected'
  ).toBeFalsy();

  const habits = await (await request.get(`${BACKEND}/api/habits`)).json();
  const matches = habits.filter((h) => h.title === uniqueTitle);
  expect(matches.length, 'a rejected duplicate-name request must not actually create a second habit').toBe(1);
});

test('[P2P] a habit name freed up by archiving can be reused', async ({ request }) => {
  const uniqueTitle = uniqueId('d10-archived-reuse');
  const original = await createHabit(request, uniqueTitle);

  const archiveResp = await request.delete(`${BACKEND}/api/habits/${original.id}`);
  expect(archiveResp.ok(), 'archiving the original habit should succeed').toBeTruthy();

  const reuseResp = await request.post(`${BACKEND}/api/habits`, { data: { title: uniqueTitle } });
  writeJson('d10_reuse_status.json', { status: reuseResp.status() });

  expect(
    reuseResp.ok(),
    'a name freed up by archiving the only habit that had it must be allowed to be reused'
  ).toBeTruthy();
});

test('[P2P] renaming a habit to a name already used by another active habit is rejected', async ({
  request
}) => {
  const habitA = await createHabit(request, uniqueId('d11-a'));
  const habitB = await createHabit(request, uniqueId('d11-b'));

  const renameResp = await request.put(`${BACKEND}/api/habits/${habitA.id}`, {
    data: { title: habitB.title }
  });
  writeJson('d11_conflict_status.json', { status: renameResp.status() });

  expect(
    renameResp.ok(),
    'renaming a habit to a name already used by another active habit must be rejected'
  ).toBeFalsy();

  const habits = await (await request.get(`${BACKEND}/api/habits`)).json();
  const found = habits.find((h) => h.id === habitA.id);
  expect(found.title, 'a rejected rename must leave the habit\u2019s original title unchanged').toBe(habitA.title);
});

test('[F2P][D11] saving a habit under the name it already has is not treated as a conflict with itself', async ({
  request
}) => {
  const habit = await createHabit(request, uniqueId('d11-self'));

  const renameResp = await request.put(`${BACKEND}/api/habits/${habit.id}`, {
    data: { title: habit.title }
  });
  writeJson('d11_self_status.json', { status: renameResp.status() });

  expect(
    renameResp.ok(),
    'saving a habit under its own current name must succeed, not be rejected as a false collision with itself'
  ).toBeTruthy();
});

test('[F2P][D12] restoring an archived habit is rejected if another active habit already has its name', async ({
  request
}) => {
  const title = uniqueId('d12-conflict');
  const original = await createHabit(request, title);

  const archiveResp = await request.delete(`${BACKEND}/api/habits/${original.id}`);
  expect(archiveResp.ok(), 'archiving the original habit should succeed').toBeTruthy();

  // A new active habit now occupies the same name the archived one had.
  await createHabit(request, title);

  const restoreResp = await request.post(`${BACKEND}/api/habits/${original.id}/restore`);
  writeJson('d12_conflict_status.json', { status: restoreResp.status() });

  expect(
    restoreResp.ok(),
    'restoring an archived habit must be rejected if its name is now taken by a different active habit'
  ).toBeFalsy();

  const archived = await (await request.get(`${BACKEND}/api/habits/archived`)).json();
  const stillArchived = archived.find((h) => h.id === original.id);
  expect(stillArchived, 'a rejected restore must leave the habit archived, not silently restore it').toBeTruthy();
});

test('[P2P] archiving a habit through the Archive button moves it to the archived list', async ({ page, request }) => {
  const habit = await createHabit(request, uniqueId('p2p-archive-ui'));
  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  await page.reload({ waitUntil: 'domcontentloaded' });

  await page.getByTestId(`archive-${habit.id}`).click();

  await expect(
    page.getByTestId('archived-list'),
    'archiving a habit through the UI should move it into the archived list'
  ).toContainText(habit.title, { timeout: 8000 });
  await expect(page.getByTestId(`habit-${habit.id}`)).toHaveCount(0);
});

test('[P2P] restoring an archived habit with no naming conflict succeeds and it reappears on the dashboard', async ({
  request
}) => {
  const habit = await createHabit(request, uniqueId('p2p-restore'));
  await request.delete(`${BACKEND}/api/habits/${habit.id}`);

  const restoreResp = await request.post(`${BACKEND}/api/habits/${habit.id}/restore`);
  expect(restoreResp.ok(), 'restoring an archived habit with no naming conflict should succeed').toBeTruthy();

  const active = await (await request.get(`${BACKEND}/api/habits`)).json();
  expect(active.some((h) => h.id === habit.id), 'a restored habit should reappear among active habits').toBeTruthy();
});

test('[F2P][D13] restoring an archived habit preserves its full log history and streak', async ({ request }) => {
  const habit = await createHabit(request, uniqueId('d13-history'));

  // Build a real 2-day streak before archiving.
  const yesterday = new Date(Date.now() - 86400000).toISOString();
  await request.post(`${BACKEND}/api/habits/${habit.id}/log`, { data: { date: yesterday } });
  await request.post(`${BACKEND}/api/habits/${habit.id}/log`, { data: { date: new Date().toISOString() } });

  const beforeArchive = await (await request.get(`${BACKEND}/api/habits`)).json();
  const beforeLogCount = beforeArchive.find((h) => h.id === habit.id).logs.length;
  expect(beforeLogCount, 'setup should have logged exactly 2 days before archiving').toBe(2);

  await request.delete(`${BACKEND}/api/habits/${habit.id}`);
  const restoreResp = await request.post(`${BACKEND}/api/habits/${habit.id}/restore`);
  expect(restoreResp.ok(), 'restoring with no naming conflict should succeed').toBeTruthy();

  const afterRestore = await (await request.get(`${BACKEND}/api/habits`)).json();
  const restored = afterRestore.find((h) => h.id === habit.id);
  writeJson('d13_restored_habit.json', restored);

  expect(
    restored.logs.length,
    'restoring a habit must be a pure archived-flag toggle -- it must never discard the habit\u2019s log history'
  ).toBe(2);
  expect(
    restored.streak,
    'a restored habit\u2019s streak must be recomputed from its preserved history, not reset to zero'
  ).toBe(2);
});

test('[F2P][D14] merging a duplicate habit deduplicates completions on the same calendar day', async ({
  request
}) => {
  const target = await createHabit(request, uniqueId('d14-target'));
  const source = await createHabit(request, uniqueId('d14-source'));

  const today = new Date().toISOString();
  await request.post(`${BACKEND}/api/habits/${target.id}/log`, { data: { date: today } });
  await request.post(`${BACKEND}/api/habits/${source.id}/log`, { data: { date: today } });

  const mergeResp = await request.post(`${BACKEND}/api/habits/${target.id}/merge`, {
    data: { sourceId: source.id }
  });
  expect(mergeResp.ok(), 'merging should succeed').toBeTruthy();
  const merged = await mergeResp.json();
  writeJson('d14_merged.json', merged);

  expect(
    merged.logs.length,
    'merging must deduplicate by calendar day -- a day logged on both habits must not become two log entries'
  ).toBe(1);
});

test('[P2P] merging a duplicate habit combines completions from different calendar days', async ({ request }) => {
  const target = await createHabit(request, uniqueId('d14-p2p-target'));
  const source = await createHabit(request, uniqueId('d14-p2p-source'));

  const today = new Date().toISOString();
  const yesterday = new Date(Date.now() - 86400000).toISOString();
  await request.post(`${BACKEND}/api/habits/${target.id}/log`, { data: { date: today } });
  await request.post(`${BACKEND}/api/habits/${source.id}/log`, { data: { date: yesterday } });

  const mergeResp = await request.post(`${BACKEND}/api/habits/${target.id}/merge`, {
    data: { sourceId: source.id }
  });
  const merged = await mergeResp.json();

  expect(
    merged.logs.length,
    'merging habits with completions on different days should combine them, not drop either one'
  ).toBe(2);

  const archived = await (await request.get(`${BACKEND}/api/habits/archived`)).json();
  const sourceStillExists = archived.find((h) => h.id === source.id);
  expect(sourceStillExists, 'the source habit should be archived after a successful merge').toBeTruthy();
});

test('[F2P][D15] a habit merged into another cannot be restored on its own', async ({ request }) => {
  const target = await createHabit(request, uniqueId('d15-target'));
  const source = await createHabit(request, uniqueId('d15-source'));

  const mergeResp = await request.post(`${BACKEND}/api/habits/${target.id}/merge`, {
    data: { sourceId: source.id }
  });
  expect(mergeResp.ok(), 'merging should succeed').toBeTruthy();

  const restoreResp = await request.post(`${BACKEND}/api/habits/${source.id}/restore`);
  writeJson('d15_restore_status.json', { status: restoreResp.status() });

  expect(
    restoreResp.ok(),
    'a habit that was merged into another one must not be restorable on its own -- that would double-represent its history'
  ).toBeFalsy();

  const archived = await (await request.get(`${BACKEND}/api/habits/archived`)).json();
  const stillArchived = archived.find((h) => h.id === source.id);
  expect(stillArchived, 'a rejected restore must leave the merged-away habit archived').toBeTruthy();
});

test('[P2P] a plainly archived habit (never merged) can still be restored normally', async ({ request }) => {
  const habit = await createHabit(request, uniqueId('d15-p2p-plain'));

  await request.delete(`${BACKEND}/api/habits/${habit.id}`);

  const restoreResp = await request.post(`${BACKEND}/api/habits/${habit.id}/restore`);
  expect(
    restoreResp.ok(),
    'a habit that was only ever plainly archived (never merged) must still be restorable'
  ).toBeTruthy();
});
