import * as alphaTab from '@coderline/alphatab';
import { buildChart, type Chart } from './core/chart';
import { extractDrumTimeline, msToTick, percussionTracks, tickToMs } from './core/extract';
import { drumName, LANES, LANE_INDEX, PALETTES, type PaletteId } from './core/lanes';
import { drawNoteShape, LaneRenderer, type NoteLook } from './view/renderer';
import './style.css';

type Track = alphaTab.model.Track;
type Score = alphaTab.model.Score;

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const ui = {
  fileInput: el<HTMLInputElement>('file-input'),
  openBtn: el<HTMLButtonElement>('open-btn'),
  sampleSel: el<HTMLSelectElement>('sample-sel'),
  trackSel: el<HTMLSelectElement>('track-sel'),
  playBtn: el<HTMLButtonElement>('play-btn'),
  stopBtn: el<HTMLButtonElement>('stop-btn'),
  speedSel: el<HTMLSelectElement>('speed-sel'),
  scrollRange: el<HTMLInputElement>('scroll-range'),
  scrollVal: el('scroll-val'),
  paletteSel: el<HTMLSelectElement>('palette-sel'),
  muteChk: el<HTMLInputElement>('mute-chk'),
  seek: el<HTMLInputElement>('seek'),
  time: el('time'),
  title: el('title'),
  status: el('status'),
  info: el('info'),
  legend: el('legend'),
  canvas: el<HTMLCanvasElement>('lanes'),
  notationWrap: el('notation-wrap'),
  notation: el('notation'),
  drop: el('drop'),
  empty: el('empty'),
  gameBtn: el<HTMLButtonElement>('game-btn'),
  hudTitle: el('hud-title'),
  hudTime: el('hud-time'),
  hudProgress: el('hud-progress'),
};

// 사이트가 하위 경로(예: GitHub Pages의 /저장소이름/)에 있어도 찾을 수 있게 빌드 기본 경로 기준으로 만든다
const asset = (path: string) => new URL(`${import.meta.env.BASE_URL}${path}`, document.baseURI).href;

const api = new alphaTab.AlphaTabApi(ui.notation, {
  core: { fontDirectory: asset('font/') },
  display: { scale: 0.8, layoutMode: alphaTab.LayoutMode.Page },
  player: {
    playerMode: alphaTab.PlayerMode.EnabledSynthesizer,
    soundFont: asset('soundfont/sonivox.sf2'),
    enableCursor: true,
    enableUserInteraction: true,
    scrollElement: ui.notationWrap,
  },
});

const renderer = new LaneRenderer(ui.canvas);

let score: Score | null = null;
let track: Track | null = null;
let chart: Chart | null = null;
let playing = false;
/** 마지막 재생 위치 이벤트 (틱, 받은 시각) */
let anchor = { tick: 0, wall: performance.now() };
let shownMs = 0;
let seeking = false;

const setStatus = (text: string, isError = false) => {
  ui.status.textContent = text;
  ui.status.classList.toggle('error', isError);
};

// ---------- 파일 불러오기 ----------

function openBytes(bytes: Uint8Array, name: string) {
  let s: Score;
  try {
    s = alphaTab.importer.ScoreLoader.loadScoreFromBytes(bytes, api.settings);
  } catch (e) {
    setStatus(`${name}을(를) 읽지 못했습니다: ${(e as Error).message}`, true);
    return;
  }
  score = s;
  chart = null;
  renderer.chart = null;
  anchor = { tick: 0, wall: performance.now() };
  shownMs = 0;

  const drums = percussionTracks(s);
  ui.title.textContent = [s.title, s.artist].filter(Boolean).join(' — ') || name;
  ui.trackSel.innerHTML = '';
  for (const t of drums) ui.trackSel.add(new Option(`${t.index + 1}. ${t.name || '드럼'}`, String(t.index)));
  ui.trackSel.disabled = drums.length < 2;
  ui.empty.hidden = true;

  if (drums.length === 0) {
    track = null;
    ui.info.textContent = '';
    setStatus('이 파일에는 드럼(퍼커션) 트랙이 없습니다.', true);
    api.renderScore(s, [0]);
    return;
  }
  track = drums[0];
  setStatus(`${name} 불러옴 · 드럼 트랙 ${drums.length}개`);
  api.renderScore(s, [track.index]);
}

async function openSample(file: string) {
  const res = await fetch(asset(`samples/${encodeURIComponent(file)}`));
  if (!res.ok) {
    setStatus(`샘플 ${file}을(를) 불러오지 못했습니다 (${res.status})`, true);
    return;
  }
  openBytes(new Uint8Array(await res.arrayBuffer()), file);
}

function rebuildChart() {
  const lookup = api.tickCache;
  if (!score || !track || !lookup) return;
  chart = buildChart(extractDrumTimeline(track, lookup));
  renderer.chart = chart;
  api.changeTrackMute([track], ui.muteChk.checked);
  showInfo(chart);
}

function showInfo(c: Chart) {
  const byLane = new Map<string, string[]>();
  for (const [key, lane] of [...c.mapping.map].sort((a, b) => a[0] - b[0])) {
    const label = LANES[LANE_INDEX[lane]].label;
    byLane.set(label, [...(byLane.get(label) ?? []), drumName(key)]);
  }
  const parts = [...byLane].map(([lane, names]) => `<b>${lane}</b> ${names.join(', ')}`);
  let text = `노트 ${c.notes.length}개 · ${parts.join(' · ')}`;
  if (c.moved || c.merged) text += ` · 같은 레인 동시 노트: 옆 레인으로 ${c.moved}개, 합침 ${c.merged}개`;
  if (c.unmappedCounts.size) {
    // 이름은 파일에 적힌 값이라 HTML로 해석되지 않게 이스케이프한다
    const un = [...c.unmappedCounts].map(([k, n]) => `${esc(c.names.get(k) ?? drumName(k))} ${n}`).join(', ');
    text += ` · <span class="warn">레인 없음: ${un}</span>`;
  }
  ui.info.innerHTML = text;
}

const esc = (s: string) => s.replace(/[&<>"']/g, ch => `&#${ch.charCodeAt(0)};`);

/** 주법 범례: 화면과 같은 그리기 함수로 그린다 */
const LEGEND: { label: string; look: NoteLook }[] = [
  { label: '열린 HH', look: { lane: 'HH', variant: 'open', ghost: false, accent: 0, grace: false } },
  { label: '하프 오픈', look: { lane: 'HH', variant: 'half', ghost: false, accent: 0, grace: false } },
  { label: '벨', look: { lane: 'RD', variant: 'bell', ghost: false, accent: 0, grace: false } },
  { label: '림샷', look: { lane: 'SD', variant: 'rimshot', ghost: false, accent: 0, grace: false } },
  { label: '사이드스틱', look: { lane: 'SD', variant: 'sidestick', ghost: false, accent: 0, grace: false } },
  { label: '초크', look: { lane: 'CY', variant: 'choke', ghost: false, accent: 0, grace: false } },
  { label: '악센트', look: { lane: 'SD', variant: 'normal', ghost: false, accent: 1, grace: false } },
  { label: '고스트', look: { lane: 'SD', variant: 'normal', ghost: true, accent: 0, grace: false } },
];

function renderLegend() {
  ui.legend.innerHTML = '';
  const dpr = window.devicePixelRatio || 1;
  for (const item of LEGEND) {
    const cv = document.createElement('canvas');
    cv.width = 46 * dpr;
    cv.height = 26 * dpr;
    cv.style.width = '46px';
    cv.style.height = '26px';
    const ctx = cv.getContext('2d')!;
    ctx.scale(dpr, dpr);
    drawNoteShape(ctx, item.look, { x: 2, w: 42 }, 15, renderer.colors[item.look.lane]);
    const span = document.createElement('span');
    span.append(cv, item.label);
    ui.legend.append(span);
  }
}

// ---------- alphaTab 이벤트 ----------

api.midiLoaded.on(() => rebuildChart());
api.soundFontLoad.on(e =>
  // 서버가 파일 크기를 알려 주지 않으면(total 0) 받은 양만 보여 준다
  setStatus(e.total > 0 ? `사운드폰트 불러오는 중 ${Math.round((e.loaded / e.total) * 100)}%` : `사운드폰트 불러오는 중 ${Math.round(e.loaded / 1024)}KB`),
);
api.playerReady.on(() => {
  ui.playBtn.disabled = false;
  ui.stopBtn.disabled = false;
  if (score) setStatus('재생 준비 완료 · 스페이스로 재생/일시정지');
});
api.playerStateChanged.on(e => {
  playing = e.state === alphaTab.synth.PlayerState.Playing;
  ui.playBtn.textContent = playing ? '일시정지' : '재생';
  anchor = { tick: api.tickPosition, wall: performance.now() };
});
api.playerPositionChanged.on(e => {
  anchor = { tick: e.currentTick, wall: performance.now() };
  if (e.isSeek && chart) shownMs = tickToMs(chart.tempo, e.currentTick);
});
api.error.on(e => setStatus(`오류: ${e.message}`, true));

// ---------- 화면 갱신 ----------

function songMs(): number {
  if (!chart) return 0;
  const base = tickToMs(chart.tempo, anchor.tick);
  if (!playing) return base;
  // 위치 이벤트 사이를 벽시계로 메운다
  return base + Math.min(performance.now() - anchor.wall, 250) * api.playbackSpeed;
}

const fmt = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

function frame() {
  const target = songMs();
  // 재생 중 작은 역행은 무시해서 노트가 떨리지 않게 한다
  if (!playing || target > shownMs || shownMs - target > 120) shownMs = target;
  renderer.draw(shownMs);

  if (chart) {
    const bar = chart.bars.findLast(b => b.ms <= shownMs);
    const bpm = chart.tempo.findLast(t => t.ms <= shownMs)?.bpm ?? chart.tempo[0].bpm;
    ui.time.textContent = `${fmt(shownMs)} / ${fmt(chart.durationMs)} · 마디 ${bar ? bar.barIndex + 1 : 1} · ${Math.round(bpm * api.playbackSpeed)} BPM`;
    if (gameMode) {
      ui.hudTime.textContent = ui.time.textContent;
      ui.hudProgress.style.width = `${Math.min(100, (shownMs / chart.durationMs) * 100)}%`;
    }
    if (!seeking) ui.seek.value = String(Math.round((shownMs / chart.durationMs) * 1000));
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

function seekToMs(ms: number) {
  if (!chart) return;
  const clamped = Math.max(0, Math.min(ms, chart.durationMs));
  api.tickPosition = Math.round(msToTick(chart.tempo, clamped));
  anchor = { tick: api.tickPosition, wall: performance.now() };
  shownMs = clamped;
}

// ---------- 조작 ----------

ui.openBtn.onclick = () => ui.fileInput.click();
ui.fileInput.onchange = async () => {
  const f = ui.fileInput.files?.[0];
  if (f) openBytes(new Uint8Array(await f.arrayBuffer()), f.name);
  ui.fileInput.value = '';
};
ui.sampleSel.onchange = () => {
  if (ui.sampleSel.value) openSample(ui.sampleSel.value);
  ui.sampleSel.value = '';
};
ui.trackSel.onchange = () => {
  if (!score) return;
  if (track) api.changeTrackMute([track], false);
  track = score.tracks[Number(ui.trackSel.value)];
  api.renderTracks([track]);
  rebuildChart();
};
ui.playBtn.onclick = () => api.playPause();
ui.stopBtn.onclick = () => {
  api.stop();
  anchor = { tick: 0, wall: performance.now() };
  shownMs = 0;
};
ui.speedSel.onchange = () => {
  api.playbackSpeed = Number(ui.speedSel.value);
};
const applyScroll = () => {
  renderer.scrollSpeed = Number(ui.scrollRange.value);
  ui.scrollVal.textContent = `${renderer.scrollSpeed.toFixed(2)}x`;
};
ui.scrollRange.oninput = applyScroll;
applyScroll();
// 노트 색 구성 (선택은 브라우저에 저장)
for (const [id, p] of Object.entries(PALETTES)) ui.paletteSel.add(new Option(p.name, id));
const applyPalette = (id: string) => {
  const key = (id in PALETTES ? id : 'gitadora') as PaletteId;
  ui.paletteSel.value = key;
  renderer.colors = PALETTES[key].colors;
  localStorage.setItem('palette', key);
  renderLegend();
};
applyPalette(localStorage.getItem('palette') ?? 'gitadora');
ui.paletteSel.onchange = () => applyPalette(ui.paletteSel.value);

ui.muteChk.onchange = () => {
  if (track) api.changeTrackMute([track], ui.muteChk.checked);
};
ui.seek.oninput = () => {
  seeking = true;
  if (chart) seekToMs((Number(ui.seek.value) / 1000) * chart.durationMs);
};
ui.seek.onchange = () => {
  seeking = false;
};

// ---------- 크게 보기 (레인 화면만 전체 화면으로) ----------

let gameMode = false;

function setGameMode(on: boolean) {
  gameMode = on;
  document.body.classList.toggle('game', on);
  ui.gameBtn.textContent = on ? '작게 보기' : '크게 보기';
  ui.hudTitle.textContent = ui.title.textContent ?? '';
  // 전체 화면은 브라우저가 막을 수 있다. 그래도 헤더·악보를 숨긴 크게 보기는 유지한다.
  if (on && !document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
  if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
}

ui.gameBtn.onclick = () => setGameMode(!gameMode);
// Esc로 전체 화면을 빠져나오면 크게 보기도 끝낸다
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement && gameMode) setGameMode(false);
});

window.addEventListener('keydown', e => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) {
    if (e.target.type !== 'range') return;
  }
  if (e.code === 'KeyF' && !e.metaKey && !e.ctrlKey && !e.altKey) {
    e.preventDefault();
    setGameMode(!gameMode);
  } else if (e.code === 'Escape' && gameMode) {
    setGameMode(false);
  } else if (e.code === 'Space') {
    e.preventDefault();
    if (!ui.playBtn.disabled) api.playPause();
  } else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
    e.preventDefault();
    seekToMs(shownMs + (e.code === 'ArrowLeft' ? -3000 : 3000));
  } else if (e.code === 'ArrowUp' || e.code === 'ArrowDown') {
    e.preventDefault();
    const v = Number(ui.scrollRange.value) + (e.code === 'ArrowUp' ? 0.25 : -0.25);
    ui.scrollRange.value = String(Math.max(Number(ui.scrollRange.min), Math.min(Number(ui.scrollRange.max), v)));
    applyScroll();
  }
});

// 끌어다 놓기
let dragDepth = 0;
window.addEventListener('dragenter', e => {
  e.preventDefault();
  dragDepth++;
  ui.drop.hidden = false;
});
window.addEventListener('dragleave', () => {
  if (--dragDepth <= 0) ui.drop.hidden = true;
});
window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('drop', async e => {
  e.preventDefault();
  dragDepth = 0;
  ui.drop.hidden = true;
  const f = e.dataTransfer?.files?.[0];
  if (f) openBytes(new Uint8Array(await f.arrayBuffer()), f.name);
});

// 개발 확인용: ?sample=Drums.gp5
const sample = new URLSearchParams(location.search).get('sample');
if (sample) openSample(sample);
