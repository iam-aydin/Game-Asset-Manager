/** Built-in tag keywords. Add your own words here; tags you create in the app
 *  are suggested too, without touching this list. */
const KEYWORDS = `
rock stone cliff boulder pebble gravel sand dirt mud grass moss leaves leaf tree trunk branch root bush plant flower
forest wood plank log water river lake ocean rain snow ice fire smoke fog cloud sky sun moon star night day wind storm
ground floor wall roof door window stairs fence gate bridge road path house cabin building ruin castle tower cave dungeon
city village interior exterior furniture chair table bed lamp light candle torch barrel crate box chest bottle
metal rust iron steel brick concrete tile glass fabric leather paper plastic paint wet dry old new broken dirty clean
character enemy boss npc player human animal creature monster zombie ghost skeleton
weapon sword knife axe gun bow shield armor ship shit shine shiny car truck boat plane vehicle
prop texture material mesh model sprite decal particle effect shader hdri rig animation
lowpoly highpoly ps1 ps2 retro pixel realistic stylized horror scary creepy dark bright cozy abandoned
music song soundtrack ambient ambience loop sfx voice footstep hit impact explosion click ui menu
calm epic sad happy tense chill energetic metalcore grunge country electronic piano guitar drums bass vocals instrumental
favorite todo wip final reference unused
`.trim().split(/\s+/);

/** One typo away from the start of the word: a wrong, missing, extra or swapped letter. */
function isNear(typed: string, word: string): boolean {
  if (typed.length < 3) return false;
  return [typed.length - 1, typed.length, typed.length + 1].some((n) => {
    const b = word.slice(0, n);
    let i = 0;
    while (i < typed.length && typed[i] === b[i]) i++;
    const a = typed.slice(i);
    const c = b.slice(i);
    return (
      a === c ||
      a.slice(1) === c.slice(1) ||
      a.slice(1) === c ||
      a === c.slice(1) ||
      (a[0] === c[1] && a[1] === c[0] && a.slice(2) === c.slice(2))
    );
  });
}

/** Nothing until something is typed. Then matching words, and the typed word itself. */
export function suggestTags(typed: string, mine: string[], taken: string[] = [], limit = 8): string[] {
  const raw = typed.trim();
  const q = raw.toLowerCase();
  if (!q) return [];

  const skip = new Set(taken.map((t) => t.toLowerCase()));
  const found: { word: string; rank: number; own: boolean }[] = [];
  [...mine, ...KEYWORDS].forEach((word, index) => {
    const w = word.toLowerCase();
    if (skip.has(w)) return;
    const rank = w === q ? 0 : w.startsWith(q) ? 1 : q.length > 1 && w.includes(q) ? 2 : isNear(q, w) ? 3 : -1;
    if (rank < 0) return;
    skip.add(w); // no duplicates
    found.push({ word, rank, own: index < mine.length });
  });
  found.sort(
    (a, b) => a.rank - b.rank || Number(b.own) - Number(a.own) || a.word.length - b.word.length || a.word.localeCompare(b.word)
  );

  const list = found.slice(0, limit - 1).map((f) => f.word);
  if (!skip.has(q)) list.push(raw);
  return list;
}
