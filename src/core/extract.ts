// alphaTab Score + 재생 틱 조회표(MidiTickLookup) → 반복이 펼쳐진 드럼 노트 목록
import type { model, midi } from '@coderline/alphatab';
import { baseKeyOf, drumName, variantOf, type Variant } from './lanes';

/** 4분음표 하나의 틱 수 (alphaTab MidiUtils.QuarterTime) */
export const QUARTER_TICKS = 960;

export interface DrumHit {
  /** 재생 순서 기준 절대 틱 (반복이 펼쳐진 값) */
  tick: number;
  /** 레인 매핑에 쓰는 기준 GM 번호 (GP 전용 주법 번호는 원래 악기 번호로 바꾼 값) */
  key: number;
  /** GP 파일의 원래 악기·주법 번호 */
  id: number;
  variant: Variant;
  /** 표시용 악기 이름 */
  name: string;
  ghost: boolean;
  /** 0 없음, 1 악센트, 2 강한 악센트 */
  accent: 0 | 1 | 2;
  /** 플램/드래그 같은 꾸밈음 */
  grace: boolean;
  /** 악보상 마디 번호 (0부터) */
  barIndex: number;
}

export interface TempoPoint {
  tick: number;
  bpm: number;
  /** 이 지점까지의 누적 시간 */
  ms: number;
}

export interface BarLine {
  tick: number;
  barIndex: number;
  /** 마디 안 박자 위치 (틱), 박자선 표시용 */
  beatTicks: number[];
}

export interface DrumTimeline {
  hits: DrumHit[];
  tempo: TempoPoint[];
  bars: BarLine[];
  endTick: number;
}

export function percussionTracks(score: model.Score): model.Track[] {
  return score.tracks.filter(t => t.staves.some(s => s.isPercussion));
}

/**
 * 노트가 어떤 악기의 어떤 주법인지 정한다.
 * 재생 소리(MIDI 번호)는 쓰지 않는다: GP는 하프 오픈을 열린 하이햇 소리로, 벨 트리를 라이드 벨 소리로 재생하는 식이라
 * 소리 번호로 판단하면 주법이 사라지고 다른 타악기가 드럼 레인에 섞인다.
 */
export function drumIdentity(note: model.Note): { id: number; key: number; variant: Variant; name: string } {
  const track = note.beat.voice.bar.staff.track;
  const idx = note.percussionArticulation;
  const art = idx >= 0 && idx < track.percussionArticulations.length ? track.percussionArticulations[idx] : null;
  // 목록에 없으면 alphaTab 규칙대로 값 자체가 GP7 주법 번호다
  const id = art ? (art.id > 0 ? art.id : art.outputMidiNumber) : idx >= 0 ? idx : note.realValue;
  const key = baseKeyOf(id);
  return { id, key, variant: variantOf(id, art), name: art?.elementType || drumName(key) };
}

export function buildTempoMap(lookup: midi.MidiTickLookup): TempoPoint[] {
  const raw: { tick: number; bpm: number }[] = [];
  for (const mb of lookup.masterBars) for (const tc of mb.tempoChanges) raw.push({ tick: tc.tick, bpm: tc.tempo });
  raw.sort((a, b) => a.tick - b.tick);

  const points: TempoPoint[] = [];
  for (const r of raw) {
    const last = points[points.length - 1];
    if (last && last.bpm === r.bpm) continue;
    if (last && last.tick === r.tick) {
      last.bpm = r.bpm;
      continue;
    }
    points.push({ tick: r.tick, bpm: r.bpm, ms: 0 });
  }
  if (points.length === 0) points.push({ tick: 0, bpm: 120, ms: 0 });
  if (points[0].tick > 0) points.unshift({ tick: 0, bpm: points[0].bpm, ms: 0 });

  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1];
    points[i].ms = p.ms + ((points[i].tick - p.tick) * 60000) / (p.bpm * QUARTER_TICKS);
  }
  return points;
}

function findTempoIndex(tempo: TempoPoint[], value: number, key: 'tick' | 'ms'): number {
  let lo = 0, hi = tempo.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (tempo[mid][key] <= value) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export function tickToMs(tempo: TempoPoint[], tick: number): number {
  const p = tempo[findTempoIndex(tempo, tick, 'tick')];
  return p.ms + ((tick - p.tick) * 60000) / (p.bpm * QUARTER_TICKS);
}

export function msToTick(tempo: TempoPoint[], ms: number): number {
  const p = tempo[findTempoIndex(tempo, ms, 'ms')];
  return p.tick + ((ms - p.ms) * p.bpm * QUARTER_TICKS) / 60000;
}

/**
 * 드럼 트랙의 노트를 재생 순서대로 펼친다.
 * 시간은 alphaTab 플레이어가 쓰는 것과 같은 틱 조회표에서 가져오고,
 * 고스트/악센트/꾸밈음 같은 노트 정보는 Score 모델에서 직접 읽는다.
 */
export function extractDrumTimeline(track: model.Track, lookup: midi.MidiTickLookup): DrumTimeline {
  const hits: DrumHit[] = [];
  const bars: BarLine[] = [];
  let endTick = 0;

  for (const mbl of lookup.masterBars) {
    const mb = mbl.masterBar;
    const barIndex = mb.index;
    endTick = Math.max(endTick, mbl.end);

    const beatLen = (QUARTER_TICKS * 4) / mb.timeSignatureDenominator;
    const beatTicks: number[] = [];
    for (let t = beatLen; t < mbl.end - mbl.start - 1; t += beatLen) beatTicks.push(t);
    bars.push({ tick: mbl.start, barIndex, beatTicks });

    for (const staff of track.staves) {
      if (!staff.isPercussion) continue;
      const bar = staff.bars[barIndex];
      if (!bar) continue;
      for (const voice of bar.voices) {
        for (const beat of voice.beats) {
          if (beat.isRest || beat.notes.length === 0) continue;
          const start = mbl.start + beat.playbackStart;
          const grace = beat.graceType !== 0;

          // 트레몰로(롤)는 연타로 펼친다
          let times = [start];
          if (beat.tremoloPicking && !grace) {
            const step = beat.tremoloPicking.getDurationAsTicks(beat.duration);
            if (step > 0) {
              times = [];
              for (let t = 0; t < beat.playbackDuration - 1; t += step) times.push(start + t);
            }
          }

          for (const note of beat.notes) {
            if (note.isTieDestination) continue;
            const ident = drumIdentity(note);
            const accent = note.accentuated === 1 ? 1 : note.accentuated === 2 ? 2 : 0;
            for (const tick of times) {
              hits.push({ tick, ...ident, ghost: note.isGhost, accent, grace, barIndex });
            }
          }
        }
      }
    }
  }

  hits.sort((a, b) => a.tick - b.tick || a.key - b.key);
  return { hits, tempo: buildTempoMap(lookup), bars, endTick };
}
