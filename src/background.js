// Tab Court service worker: opens the courtroom and handles probation reminders.

const COURT_URL = chrome.runtime.getURL("court.html");

// One click (or Alt+Shift+T): the court opens and the trial starts straight away.
chrome.action.onClicked.addListener(async () => {
  const existing = await chrome.tabs.query({ url: COURT_URL + "*" });
  if (existing.length) {
    await chrome.tabs.update(existing[0].id, { active: true });
    await chrome.windows.update(existing[0].windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url: COURT_URL + "?auto=1" });
  }
});

// Probation: the tab was closed with a reminder. When the alarm fires, notify and offer to reopen.
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (!alarm.name.startsWith("probation:")) return;
  const { probation = {} } = await chrome.storage.local.get("probation");
  const item = probation[alarm.name];
  if (!item) return;
  chrome.notifications.create(alarm.name, {
    type: "basic",
    iconUrl: "icons/icon128.png",
    title: "Tab Court: probation hearing",
    message: `"${item.title}" is back for review. Click to reopen it.`,
    priority: 2,
  });
});

chrome.notifications.onClicked.addListener(async (id) => {
  if (!id.startsWith("probation:")) return;
  const { probation = {} } = await chrome.storage.local.get("probation");
  const item = probation[id];
  if (item) {
    await chrome.tabs.create({ url: item.url });
    delete probation[id];
    await chrome.storage.local.set({ probation });
  }
  chrome.notifications.clear(id);
});
