// Node(테스트·스크립트)에서 GP 파일을 읽어 채보를 만드는 도우미. 브라우저에서는 AlphaTabApi가 같은 일을 한다.
import * as alphaTab from '@coderline/alphatab';
import { buildChart, type Chart } from './chart';
import { extractDrumTimeline, percussionTracks, type DrumTimeline } from './extract';

export function loadScore(bytes: Uint8Array) {
  const settings = new alphaTab.Settings();
  const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(bytes, settings);
  // 플레이어와 같은 방식으로 MIDI를 만들면서 재생 순서 틱 조회표를 얻는다
  const noop = new Proxy({}, { get: () => () => {} }) as alphaTab.midi.IMidiFileHandler;
  const generator = new alphaTab.midi.MidiFileGenerator(score, settings, noop);
  generator.generate();
  return { score, lookup: generator.tickLookup };
}

export function loadDrumChart(bytes: Uint8Array, trackIndex?: number): {
  score: alphaTab.model.Score;
  track: alphaTab.model.Track | undefined;
  timeline: DrumTimeline | undefined;
  chart: Chart | undefined;
  playOrder: number[];
} {
  const { score, lookup } = loadScore(bytes);
  const playOrder = lookup.masterBars.map(m => m.masterBar.index);
  const track = trackIndex !== undefined ? score.tracks[trackIndex] : percussionTracks(score)[0];
  if (!track) return { score, track, timeline: undefined, chart: undefined, playOrder };
  const timeline = extractDrumTimeline(track, lookup);
  return { score, track, timeline, chart: buildChart(timeline), playOrder };
}
