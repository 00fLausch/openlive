import { createNarrationChoices } from "@openlive/shared/speech/progress";

// Older agents send a fixed German phrase per tool kind. Only translate these
// exact cues. Current agents manage their own timing and all other speech passes through.
const legacy = new Set([
  "Ich schaue mir das gerade noch an.", "Ich passe das gerade an.",
  "Ich räume das gerade auf.", "Ich verschiebe die Dateien gerade.",
  "Ich suche gerade noch danach.", "Ich kümmere mich gerade darum.",
  "Ich denke gerade noch darüber nach.", "Ich schaue gerade noch nach.",
]);
const pick = createNarrationChoices();

export function progressSpeech(speak: (text: string) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last = -Infinity;
  let count = 0;
  const used = new Set<string>();
  const stop = () => clearTimeout(timer);
  function cue() {
    stop();
    if (count >= 4) return;
    const wait = 8000 - (Date.now() - last);
    if (wait > 0) { timer = setTimeout(cue, wait); return; }
    last = Date.now();
    speak(count++ === 0 ? pick.opening() : pick.followUp(used));
    if (count < 4) timer = setTimeout(cue, 8000);
  }
  return {
    say(text: string) {
      if (legacy.has(text.trim())) cue();
      else { stop(); speak(text); }
    },
    stop,
    reset() { stop(); count = 0; last = -Infinity; used.clear(); },
  };
}
