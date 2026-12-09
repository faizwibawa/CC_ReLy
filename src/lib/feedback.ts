/** Voice and vibration feedback for Drive mode (browser Web Speech + Vibration APIs). */

const KEY = "rely.feedback";

export interface FeedbackPrefs { voice: boolean; vibrate: boolean }

export function loadPrefs(): FeedbackPrefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { voice: true, vibrate: true, ...JSON.parse(raw) };
  } catch { /* storage unavailable */ }
  return { voice: true, vibrate: true };
}

export function savePrefs(p: FeedbackPrefs) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* ignore */ }
}

export function speak(text: string) {
  if (!("speechSynthesis" in window)) return false;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "id-ID";
  u.rate = 1.05;
  window.speechSynthesis.speak(u);
  return true;
}

/** Short pulse = green ahead, triple pulse = prepare to stop. */
export function buzz(kind: "go" | "stop" | "alert") {
  if (!("vibrate" in navigator)) return false;
  const pattern = { go: [120], stop: [90, 80, 90, 80, 90], alert: [300, 120, 300] }[kind];
  return navigator.vibrate(pattern);
}
