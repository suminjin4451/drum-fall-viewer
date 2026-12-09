// 드럼 노트 목록 → 레인 채보 (매핑 + 같은 레인 동시 노트 정리)
import { type DrumTimeline, type TempoPoint, tickToMs } from './extract';
import { buildLaneMapping, type LaneId, type LaneMapping, type Variant } from './lanes';

export interface ChartNote {
  ms: number;
  tick: number;
  lane: LaneId;
  /** 레인 매핑 기준 GM 번호 */
  key: number;
  /** GP 원래 악기·주법 번호 */
  id: number;
  variant: Variant;
  ghost: boolean;
  accent: 0 | 1 | 2;
  grace: boolean;
  barIndex: number;
}

export interface ChartBar {
  ms: number;
  barIndex: number;
  beatsMs: number[];
}

export interface Chart {
  notes: ChartNote[];
  bars: ChartBar[];
  tempo: TempoPoint[];
  durationMs: number;
  mapping: LaneMapping;
  /** 레인에 못 넣은 노트 수 (악기 번호별) */
  unmappedCounts: Map<number, number>;
  /** 악기 번호 → 파일에 적힌 악기 이름 */
  names: Map<number, string>;
  /** 같은 레인 동시 노트를 옮긴 수 / 합친 수 */
  moved: number;
  merged: number;
}

/** 같은 레인에 동시 노트가 오면 옮겨 볼 레인 */
const ALTERNATE: Partial<Record<LaneId, LaneId[]>> = {
  CY: ['LC', 'RD'],
  LC: ['CY'],
  RD: ['CY'],
  HT: ['LT'],
  LT: ['HT', 'FT'],
  FT: ['LT'],
};

export function buildChart(tl: DrumTimeline): Chart {
  const mapping = buildLaneMapping(tl.hits.map(h => h.key));
  const unmappedCounts = new Map<number, number>();
  const names = new Map<number, string>();
  const notes: ChartNote[] = [];
  let moved = 0, merged = 0;

  // 같은 틱끼리 묶어서 처리
  let i = 0;
  while (i < tl.hits.length) {
    const tick = tl.hits[i].tick;
    const group: ChartNote[] = [];
    for (; i < tl.hits.length && tl.hits[i].tick === tick; i++) {
      const h = tl.hits[i];
      if (!names.has(h.key)) names.set(h.key, h.name);
      const lane = mapping.map.get(h.key);
      if (!lane) {
        unmappedCounts.set(h.key, (unmappedCounts.get(h.key) ?? 0) + 1);
        continue;
      }
      const note: ChartNote = {
        ms: tickToMs(tl.tempo, h.tick), tick: h.tick, lane, key: h.key, id: h.id, variant: h.variant,
        ghost: h.ghost, accent: h.accent, grace: h.grace, barIndex: h.barIndex,
      };
      const clash = group.find(n => n.lane === note.lane);
      if (!clash) {
        group.push(note);
        continue;
      }
      // 같은 소리면 합치고, 다른 소리면 빈 옆 레인으로 옮긴다
      const free = clash.key !== note.key ? ALTERNATE[note.lane]?.find(l => !group.some(n => n.lane === l)) : undefined;
      if (free) {
        group.push({ ...note, lane: free });
        moved++;
      } else {
        clash.accent = Math.max(clash.accent, note.accent) as 0 | 1 | 2;
        clash.ghost = clash.ghost && note.ghost;
        if (clash.variant === 'normal') clash.variant = note.variant;
        merged++;
      }
    }
    notes.push(...group);
  }

  const bars: ChartBar[] = tl.bars.map(b => ({
    ms: tickToMs(tl.tempo, b.tick),
    barIndex: b.barIndex,
    beatsMs: b.beatTicks.map(t => tickToMs(tl.tempo, b.tick + t)),
  }));

  return {
    notes, bars, tempo: tl.tempo, durationMs: tickToMs(tl.tempo, tl.endTick),
    mapping, unmappedCounts, names, moved, merged,
  };
}
