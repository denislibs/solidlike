// krausest-style word lists. Build a Row with a randomly-composed label
// from "adjective colour noun". Identical pool to js-framework-benchmark
// so the cost characteristics (string length, allocation cardinality)
// match what comparable frameworks are measured against.

const ADJECTIVES = [
  'pretty', 'large', 'big', 'small', 'tall', 'short', 'long', 'handsome',
  'plain', 'quaint', 'clean', 'elegant', 'easy', 'angry', 'crazy', 'helpful',
  'mushy', 'odd', 'unsightly', 'adorable', 'important', 'inexpensive',
  'cheap', 'expensive', 'fancy',
];
const COLOURS = [
  'red', 'yellow', 'blue', 'green', 'pink', 'brown', 'purple', 'brown',
  'white', 'black', 'orange',
];
const NOUNS = [
  'table', 'chair', 'house', 'bbq', 'desk', 'car', 'pony', 'cookie', 'sandwich',
  'burger', 'pizza', 'mouse', 'keyboard',
];

let nextId = 1;
function rand(max: number): number {
  return Math.floor(Math.random() * max);
}

export interface RowData {
  id: number;
  label: string;
}

export function buildData(count: number): RowData[] {
  const out: RowData[] = new Array(count);
  for (let i = 0; i < count; i++) {
    out[i] = {
      id: nextId++,
      label:
        ADJECTIVES[rand(ADJECTIVES.length)] +
        ' ' +
        COLOURS[rand(COLOURS.length)] +
        ' ' +
        NOUNS[rand(NOUNS.length)],
    };
  }
  return out;
}

export function resetIds(): void {
  nextId = 1;
}
