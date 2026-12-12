// Splits the streamed reply into sentences for TTS as they arrive, so speech
// starts while the model is still writing. The bubble shows the raw text; the
// spoken text goes through `speakable` (no symbols, no emoji). Pure.

import { speakable } from "../voice/native-models.js";

// A sentence ends at . ! ? … (optionally closed by a quote or bracket) followed
// by whitespace or the end. A digit before the dot keeps "3.5" whole.
const END = /(?<![0-9])[.!?…]+["')»]?(?=\s|$)/;
/** A run without any sentence end this long is cut at its last space, so TTS
 *  can start instead of waiting for punctuation that may never come. */
const MAX_CHARS = 320;

export class SentenceSplitter {
  private buf = "";

  /** Feed a streamed delta; returns the sentences now complete, as spoken text. */
  push(delta: string): string[] {
    this.buf += delta;
    const out: string[] = [];
    for (;;) {
      const m = END.exec(this.buf);
      if (!m) break;
      const sentence = this.buf.slice(0, m.index + m[0].length);
      this.buf = this.buf.slice(m.index + m[0].length);
      const spoken = speakable(sentence);
      if (spoken.trim()) out.push(spoken.trim());
    }
    if (this.buf.length > MAX_CHARS) {
      // Cut at the last space within the limit, so a spoken chunk stays bounded.
      const sp = this.buf.lastIndexOf(" ", MAX_CHARS);
      if (sp > 40) {
        const sentence = this.buf.slice(0, sp);
        this.buf = this.buf.slice(sp + 1);
        const spoken = speakable(sentence);
        if (spoken.trim()) out.push(spoken.trim());
      }
    }
    return out;
  }

  /** The remainder at the end of a turn (no closing punctuation). */
  flush(): string {
    const spoken = speakable(this.buf).trim();
    this.buf = "";
    return spoken;
  }

  reset() { this.buf = ""; }
}