import type { JustificationMode } from "./justificationModes";

export type MeasuredWord = {
  text: string;
  width: number;
  left: number;
  right: number;
  glyphs: number;
};

export type JustifiedLine = {
  from: number;
  to: number;
  scale: number;
  tracking: number[];
  spaces: number[];
  filled: boolean;
};

type Options = {
  width: number;
  indent: number;
  fontSize: number;
  spaceWidth: number;
  mode: Exclude<JustificationMode, "wordSpacing">;
};

type Candidate = {
  from: number;
  to: number;
  indent: number;
  slack: number;
  advance: number;
  gaps: number;
  letters: number;
  peak: number;
  miss: number;
  final: boolean;
};

type Variable = {
  min: number;
  max: number;
  prior: number;
  compliance: number;
  expansion?: number;
  opticalFloor?: number;
  opticalWeight?: number;
};

type Gap = { center: number; ink: number };
type Link = { from: number; to: number; strength: number };
type Line = JustifiedLine & { gaps: Gap[]; density: number; cost: number };
type State = { line?: Line; score: number; links: Link[]; previous?: State };

const scaleLimit = 0.012;
const minimumGap = 0.62;
const preferredPeak = 1.48;
const peakAllowance = 0.04;
const opticalTarget = 0.65;
const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

function trackingWeight({ text, glyphs }: MeasuredWord) {
  if (!/^\p{Script=Latin}{4,}$/u.test(text) || text === text.toUpperCase())
    return 0;
  const length = glyphs < 6 ? 0.35 : glyphs < 9 ? 0.72 : 1;
  return text === text.toLowerCase() ? length : length * 0.6;
}

function atPressure(v: Variable, pressure: number) {
  const response = pressure > 0 ? (v.expansion ?? v.compliance) : v.compliance;
  let advance = v.prior + response * pressure;
  if (v.opticalWeight && advance < v.opticalFloor!) {
    const pull = v.opticalWeight * response;
    advance = (advance + pull * v.opticalFloor!) / (1 + pull);
  }
  return clamp(advance, v.min, v.max);
}

function allocate(variables: Variable[], slack: number) {
  let low = Infinity;
  let high = -Infinity;
  for (const v of variables) {
    const pressure = (value: number, response: number) =>
      (value - v.prior) / response +
      (v.opticalWeight
        ? v.opticalWeight * Math.min(0, value - v.opticalFloor!)
        : 0);
    low = Math.min(low, pressure(v.min, v.compliance));
    high = Math.max(high, pressure(v.max, v.expansion ?? v.compliance));
  }
  // A shared constraint multiplier allocates the line's slack at minimum cost.
  for (let i = 0; i < 24; i++) {
    const pressure = (low + high) / 2;
    const total = variables.reduce(
      (sum, v) => sum + atPressure(v, pressure),
      0,
    );
    if (total < slack) low = pressure;
    else high = pressure;
  }
  const values = variables.map((v) => atPressure(v, (low + high) / 2));
  const cost = values.reduce((sum, value, i) => {
    const v = variables[i];
    const response =
      value > v.prior ? (v.expansion ?? v.compliance) : v.compliance;
    const optical = v.opticalWeight
      ? v.opticalWeight * Math.min(0, value - v.opticalFloor!) ** 2
      : 0;
    return sum + (value - v.prior) ** 2 / response + optical;
  }, 0);
  return { values, cost };
}

function gapLinks(previous: Gap[], next: Gap[], em: number, space: number) {
  let cursor = 0;
  const links: Link[] = [];
  for (const [from, a] of previous.entries()) {
    if (a.ink < 0.64 * space) continue;
    while (cursor < next.length && next[cursor].center < a.center - 0.36 * em)
      cursor++;
    let best: Link | undefined;
    for (
      let to = cursor;
      to < next.length && next[to].center <= a.center + 0.36 * em;
      to++
    ) {
      const b = next[to];
      const distance = Math.abs(a.center - b.center);
      const radius = Math.min(
        0.36 * em,
        0.14 * em + 0.18 * Math.min(a.ink, b.ink),
      );
      if (b.ink < 0.64 * space || distance >= radius) continue;
      const strength =
        (1 - distance / radius) * Math.min(3, Math.sqrt(a.ink * b.ink) / space);
      if (!best || best.strength < strength) best = { from, to, strength };
    }
    if (best) {
      links.push(best);
      cursor = best.to + 1;
    }
  }
  return links;
}

function riverCost(earlier: Link[], later: Link[]) {
  let index = 0;
  let cost = 0;
  for (const link of later) {
    while (index < earlier.length && earlier[index].to < link.from) index++;
    if (earlier[index]?.to === link.from)
      cost += 0.65 + 1.65 * Math.sqrt(earlier[index].strength * link.strength);
  }
  return cost;
}

/** Compose LTR prose from natural advances and ink bearings. Adapted from
 * the attached Perceptual Justification reference, including its bounded
 * allocation, paragraph-wide gap ceiling and multi-line river penalties. */
export function composeJustifiedParagraph(
  words: MeasuredWord[],
  options: Options,
): JustifiedLine[] {
  const { width, indent, fontSize: em, spaceWidth: space, mode } = options;
  const perceptual = mode === "perceptual";
  const trackingOnly = mode === "tracking";
  const n = words.length;
  const weights = words.map((word) =>
    perceptual ? (word.glyphs - 1) * trackingWeight(word) : 0,
  );
  const shrink = em * 0.013 * (1 - scaleLimit);
  const grow = em * 0.064 * (1 - scaleLimit);
  const choices: Candidate[][] = Array.from({ length: n }, (_, from) => {
    let advance = 0;
    let weight = 0;
    let glyphs = 0;
    const first = from === 0 ? indent : 0;
    const lines: Candidate[] = [];
    for (let to = from + 1; to <= n; to++) {
      advance += words[to - 1].width;
      weight += weights[to - 1];
      glyphs += words[to - 1].glyphs;
      const gaps = to - from - 1;
      const letters = glyphs + gaps - 1;
      const slack = width - first - advance - gaps * space;
      const scale = perceptual ? advance * scaleLimit : 0;
      const availableShrink = trackingOnly
        ? letters * em * 0.025
        : scale + weight * shrink + gaps * space * (1 - minimumGap);
      if (gaps && slack < -availableShrink) break;
      const final = to === n;
      let peak = 0,
        miss = 0;
      if (final) {
        if (slack < -0.01) {
          if (gaps) break;
          miss = 1;
        }
      } else if (trackingOnly) {
        if (
          !letters ||
          slack < -availableShrink ||
          slack > letters * em * 0.12
        ) {
          if (gaps) continue;
          miss = 1;
        } else peak = Math.abs(slack / (letters * em));
      } else if (!gaps) {
        if (slack < -availableShrink || slack > scale + weight * grow) miss = 1;
      } else {
        peak = Math.max(
          minimumGap,
          1 + (slack - scale - weight * grow) / (gaps * space),
        );
      }
      lines.push({
        from,
        to,
        indent: first,
        slack,
        advance,
        gaps,
        letters,
        peak,
        miss,
        final,
      });
    }
    return lines;
  });

  const misses = Array<number>(n + 1).fill(Infinity);
  const peaks = Array<number>(n + 1).fill(Infinity);
  misses[n] = peaks[n] = 0;
  for (let from = n - 1; from >= 0; from--)
    for (const line of choices[from]) {
      const count = line.miss + misses[line.to];
      const peak = Math.max(line.peak, peaks[line.to]);
      if (
        count < misses[from] ||
        (count === misses[from] && peak < peaks[from])
      ) {
        misses[from] = count;
        peaks[from] = peak;
      }
    }
  const ceiling = trackingOnly
    ? Math.max(0.025, peaks[0] + 0.008)
    : Math.max(preferredPeak, peaks[0] + peakAllowance);

  const fit = (candidate: Candidate): Line => {
    const { from, to, slack, advance, gaps, letters, final, miss } = candidate;
    const run = words.slice(from, to);
    const bearings = run.slice(1).map((word, i) => run[i].right + word.left);
    const filled = !final && !miss;
    const tracking = run.map(() => 0);
    let spaces = bearings.map(() => space);
    let scale = 1;
    let cost = miss ? 18 * (slack / em) ** 2 : 0;
    if (final && from)
      cost += 3 * (Math.max(0, width * 0.31 - (width - slack)) / em) ** 2;

    if (filled && trackingOnly) {
      const interval = slack / letters;
      tracking.fill(interval);
      spaces.fill(space + 2 * interval);
      cost = 0.8 + run.length * (interval / (em * 0.03)) ** 2;
    } else if (filled && perceptual) {
      const mean =
        bearings.reduce((sum, value) => sum + value, 0) / (gaps || 1);
      const gapCeiling = Math.min(
        ceiling,
        Math.max(preferredPeak, candidate.peak + peakAllowance),
      );
      const variables: Variable[] = bearings.map((bearing) => ({
        prior: clamp((mean - bearing) * 0.32, -0.19 * space, 0.19 * space),
        compliance: (em * 0.056) ** 2,
        min: (minimumGap - 1) * space,
        max: (gapCeiling - 1) * space,
        opticalFloor: (opticalTarget - 1) * space - bearing,
        opticalWeight: 12 / space ** 2,
      }));
      const tracked: number[] = [];
      run.forEach((_, i) => {
        const weight = weights[from + i];
        if (!weight) return;
        tracked.push(i);
        variables.push({
          prior: 0,
          compliance: weight * (em * 0.01) ** 2,
          expansion: weight * (em * 0.017) ** 2,
          min: -weight * shrink,
          max: weight * grow,
        });
      });
      variables.push({
        prior: 0,
        compliance: Math.max(0.00001, (advance * 0.006) ** 2 / run.length),
        min: -advance * scaleLimit,
        max: advance * scaleLimit,
      });
      const result = allocate(variables, slack);
      // A single-word line has no gaps to absorb subpixel solver error.
      const glyphAdjustment = gaps
        ? result.values.at(-1)!
        : clamp(
            slack -
              result.values.slice(0, -1).reduce((sum, value) => sum + value, 0),
            -advance * scaleLimit,
            advance * scaleLimit,
          );
      scale = advance ? 1 + glyphAdjustment / advance : 1;
      tracked.forEach((i, j) => {
        tracking[i] = result.values[gaps + j] / ((run[i].glyphs - 1) * scale);
      });
      const residual =
        slack - result.values.reduce((sum, value) => sum + value, 0);
      spaces = spaces.map(
        (value, i) => value + result.values[i] + residual / gaps,
      );
      cost = 0.8 + 0.42 * result.cost;
    } else if (filled) {
      spaces.fill(space + slack / gaps);
      cost = 0.8;
    }

    let x = candidate.indent;
    const ink = spaces.map((gap, i) => {
      x += (run[i].width + (run[i].glyphs - 1) * tracking[i]) * scale;
      const left = x - run[i].right * scale;
      x += gap;
      const right = x + run[i + 1].left * scale;
      if (filled && !trackingOnly) {
        const ratio = gap / space;
        cost +=
          1.25 * (ratio - 1) ** 2 +
          2.2 * Math.max(0, ratio - 1.28) ** 3 +
          8 * Math.max(0, opticalTarget - (right - left) / space) ** 2;
      }
      return { center: (left + right) / 2, ink: Math.max(0, right - left) };
    });
    const density = gaps
      ? spaces.reduce((sum, value) => sum + value, 0) / (gaps * space)
      : 1;
    return {
      from,
      to,
      scale,
      tracking,
      spaces,
      filled,
      gaps: ink,
      density,
      cost,
    };
  };

  // For each pair of adjacent candidate lines, retain the best path ending
  // in that pair. The preceding link set is enough to score a continuing river.
  const layers: State[][][] = Array.from({ length: n }, () => []);
  if (!n) return [];
  layers[0].push([{ score: 0, links: [] }]);
  let winner: State | undefined;
  for (let from = 0; from < n; from++) {
    const groups = layers[from];
    if (!groups.length) continue;
    layers[from] = [];
    for (const candidate of choices[from]) {
      if (
        candidate.miss + misses[candidate.to] !== misses[from] ||
        Math.max(candidate.peak, peaks[candidate.to]) > ceiling
      )
        continue;
      const line = fit(candidate);
      const states: State[] = [];
      for (const group of groups) {
        const prior = group[0].line;
        const links = prior ? gapLinks(prior.gaps, line.gaps, em, space) : [];
        const densityCost =
          !candidate.final && prior?.gaps.length && line.gaps.length
            ? 4 * (line.density - prior.density) ** 2
            : 0;
        let previous: State | undefined;
        let score = Infinity;
        for (const state of group) {
          if (state.score >= score) continue;
          const next = state.score + riverCost(state.links, links);
          if (next < score) {
            previous = state;
            score = next;
          }
        }
        const next = {
          line,
          links,
          previous,
          score:
            score +
            line.cost +
            densityCost +
            links.reduce((sum, link) => sum + 0.34 * link.strength, 0),
        };
        if (!candidate.final) states.push(next);
        else if (!winner || next.score < winner.score) winner = next;
      }
      if (states.length) layers[candidate.to].push(states);
    }
  }
  const result: JustifiedLine[] = [];
  for (let state = winner; state?.line; state = state.previous)
    result.push(state.line);
  return result.reverse();
}
