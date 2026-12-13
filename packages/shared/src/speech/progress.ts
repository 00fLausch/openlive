const OPENINGS = [
  "Moment, ich schau mal nach.",
  "Das schau ich mir mal genauer an.",
  "Sekunde, da schau ich mal nach.",
  "Ich prüf das mal",
];
const FOLLOW_UPS = [
  "Ein kleinen Moment noch.", "Ich hab’s gleich.", "In der Ruhe liegt die Kraft.",
  "Gleich geht’s los.", "Ich bin dran.", "Einen Augenblick noch.", "Bin gleich so weit.",
  "Das dauert nicht mehr lange.", "Fast geschafft.", "Nur noch ein kleines bisschen.",
  "Ich kümmere mich drum.", "Gleich ist es so weit.", "Es geht voran.",
  "Gleich haben wir’s.", "E bissl Geduld noch.",
];

// Draw only when speech is emitted. A fast or canceled tool consumes no line.
// Keep the bags across turns and reconnects, including the first draw after refill.
function drawFrom(lines: string[]) {
  let bag: string[] = [];
  let previous: string | undefined;
  return (used?: Set<string>) => {
    if (!bag.length) bag = [...lines];
    const candidates = bag.filter(line => line !== previous && !used?.has(line));
    const pool = candidates.length ? candidates : lines.filter(line => line !== previous && !used?.has(line));
    const line = pool[Math.floor(Math.random() * pool.length)]!;
    bag = bag.filter(item => item !== line);
    previous = line;
    used?.add(line);
    return line;
  };
}

export const createNarrationChoices = () => ({
  opening: drawFrom(OPENINGS), followUp: drawFrom(FOLLOW_UPS),
});
