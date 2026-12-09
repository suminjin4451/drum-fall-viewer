// 낙하 레인 캔버스 렌더러
import type { Chart, ChartNote } from '../core/chart';
import { LANES, LANE_INDEX, PALETTES, type LaneId } from '../core/lanes';

const CYMBAL_LANES = new Set<LaneId>(['LC', 'HH', 'CY', 'RD']);
const HIT_FLASH_MS = 140;
/** 크기 배율 1일 때의 기준 레인 폭 */
const BASE_FIELD_WIDTH = 620;
const MAX_SCALE = 2.4;

export class LaneRenderer {
  private ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private w = 0;
  private h = 0;
  chart: Chart | null = null;
  /** 1.0 = 크기 배율 1에서 초당 300px */
  scrollSpeed = 1.25;
  /** 레인별 노트 색 */
  colors: Record<LaneId, string> = PALETTES.gitadora.colors;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }

  private resize() {
    this.dpr = window.devicePixelRatio || 1;
    const r = this.canvas.getBoundingClientRect();
    this.w = r.width;
    this.h = r.height;
    this.canvas.width = Math.round(r.width * this.dpr);
    this.canvas.height = Math.round(r.height * this.dpr);
  }

  /**
   * 레인 배치와 크기 배율.
   * 화면이 크면(전체 화면 등) 레인 폭을 화면 높이에 맞춰 넓히고, 노트·글자·스크롤 속도를 같은 배율로 키운다.
   * 작은 화면에서는 배율 1(기준 크기)을 유지한다.
   */
  private layout() {
    const margin = 34; // 왼쪽은 마디 번호 자리
    const room = this.w - margin - 10;
    const target = Math.min(Math.max(BASE_FIELD_WIDTH, this.h * 0.9), BASE_FIELD_WIDTH * MAX_SCALE);
    const fieldW = Math.min(room, target);
    const scale = Math.max(1, fieldW / BASE_FIELD_WIDTH);
    const left = margin + (room - fieldW) / 2;
    const total = LANES.reduce((s, l) => s + l.width, 0);
    let x = left;
    const lanes = LANES.map(l => {
      const lw = (l.width / total) * fieldW;
      const r = { x, w: lw };
      x += lw;
      return r;
    });
    return { left, fieldW, lanes, scale };
  }

  draw(nowMs: number) {
    const { ctx, w, h } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#0d0f14';
    ctx.fillRect(0, 0, w, h);

    const { left, fieldW, lanes, scale: s } = this.layout();
    const judgeY = h - 96 * s;
    const pxPerMs = this.scrollSpeed * 0.3 * s;
    const aheadMs = judgeY / pxPerMs;
    const yOf = (ms: number) => judgeY - (ms - nowMs) * pxPerMs;
    const flashH = 140 * s;

    // 레인 배경
    lanes.forEach((l, i) => {
      ctx.fillStyle = i % 2 ? '#141822' : '#11141c';
      ctx.fillRect(l.x, 0, l.w, h);
    });

    const chart = this.chart;
    if (chart) {
      // 마디선 / 박자선
      ctx.font = `${Math.round(11 * s)}px ui-monospace, monospace`;
      ctx.textAlign = 'right';
      for (const bar of chart.bars) {
        for (const b of bar.beatsMs) {
          const y = yOf(b);
          if (y < 0 || y > judgeY) continue;
          ctx.fillStyle = 'rgba(255,255,255,0.06)';
          ctx.fillRect(left, y, fieldW, 1);
        }
        const y = yOf(bar.ms);
        if (y < -20 || y > judgeY) continue;
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        ctx.fillRect(left, y, fieldW, 2 * s);
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.fillText(String(bar.barIndex + 1), left - 6, y + 4 * s);
      }

      // 판정선에 닿은 노트의 빛
      const notes = chart.notes;
      const from = lowerBound(notes, nowMs - HIT_FLASH_MS);
      for (let i = from; i < notes.length && notes[i].ms <= nowMs; i++) {
        const n = notes[i];
        const l = lanes[LANE_INDEX[n.lane]];
        const t = 1 - (nowMs - n.ms) / HIT_FLASH_MS;
        const grad = ctx.createLinearGradient(0, judgeY - flashH, 0, judgeY);
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(1, hexA(this.colors[n.lane], (n.ghost ? 0.25 : 0.55) * t));
        ctx.fillStyle = grad;
        ctx.fillRect(l.x, judgeY - flashH, l.w, flashH);
      }

      // 노트 (먼 것부터 그려서 가까운 것이 위로)
      const end = lowerBound(notes, nowMs + aheadMs + 50);
      for (let i = end - 1; i >= lowerBound(notes, nowMs); i--) {
        const n = notes[i];
        drawNoteShape(ctx, n, lanes[LANE_INDEX[n.lane]], yOf(n.ms), this.colors[n.lane], s);
      }
    }

    // 레인 구분선
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    for (const l of lanes) ctx.fillRect(l.x, 0, 1, h);
    ctx.fillRect(left + fieldW, 0, 1, h);

    // 판정선과 레인 이름
    ctx.fillStyle = '#e9edf5';
    ctx.fillRect(left, judgeY - 1.5 * s, fieldW, 3 * s);
    ctx.textAlign = 'center';
    ctx.font = `600 ${Math.round(11 * s)}px system-ui, sans-serif`;
    lanes.forEach((l, i) => {
      const def = LANES[i];
      const top = judgeY + 8 * s;
      ctx.fillStyle = hexA(this.colors[def.id], 0.18);
      ctx.fillRect(l.x + 2, top, l.w - 4, 36 * s);
      ctx.fillStyle = this.colors[def.id];
      ctx.fillRect(l.x + 2, top, l.w - 4, 3 * s);
      ctx.fillStyle = '#cfd6e4';
      ctx.fillText(def.label, l.x + l.w / 2, top + 24 * s);
    });
  }
}

export type NoteLook = Pick<ChartNote, 'lane' | 'variant' | 'ghost' | 'accent' | 'grace'>;

/**
 * 노트 하나를 그린다. 주법은 모양으로 구분한다. s는 크기 배율.
 * 열림 = 오른쪽 위 원, 하프 오픈 = 사선 그은 원, 벨 = 마름모, 림샷 = 양옆 괄호,
 * 사이드스틱 = 속 빈 노트, 초크 = 오른쪽 끝 세로 막대, 악센트 = 흰 테두리, 고스트 = 작고 흐리게.
 */
export function drawNoteShape(
  ctx: CanvasRenderingContext2D,
  n: NoteLook,
  l: { x: number; w: number },
  y: number,
  color: string,
  s = 1,
) {
  const full = l.w - 8 * s;
  let nw = n.ghost ? full * 0.55 : n.grace ? full * 0.7 : full;
  if (n.variant === 'rimshot') nw -= 8 * s; // 괄호 자리
  const nh = (n.grace ? 7 : n.accent ? 16 : 12) * s;
  const x = l.x + (l.w - nw) / 2;
  const top = y - nh / 2;

  const shape = () => {
    ctx.beginPath();
    if (n.variant === 'bell') {
      ctx.moveTo(x, y);
      ctx.lineTo(x + nw / 2, top - 4 * s);
      ctx.lineTo(x + nw, y);
      ctx.lineTo(x + nw / 2, top + nh + 4 * s);
      ctx.closePath();
    } else {
      ctx.roundRect(x, top, nw, nh, 3 * s);
    }
  };

  ctx.globalAlpha = n.ghost ? 0.5 : 1;
  shape();
  if (n.variant === 'sidestick') {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5 * s;
    ctx.stroke();
  } else {
    ctx.fillStyle = color;
    ctx.fill();
    if (CYMBAL_LANES.has(n.lane) && n.variant !== 'bell') {
      // 심벌 계열은 가운데 어두운 줄로 구분
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fillRect(x + 3 * s, y - s, nw - 6 * s, 2 * s);
    }
  }
  if (n.accent) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2 * s;
    shape();
    ctx.stroke();
  }

  ctx.strokeStyle = '#ffffff';
  ctx.fillStyle = '#ffffff';
  ctx.lineWidth = 1.5 * s;
  switch (n.variant) {
    case 'open':
    case 'half': {
      const r = 4 * s, cx = x + nw - 2 * s, cy = top - 5 * s;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      if (n.variant === 'half') {
        ctx.moveTo(cx - r, cy + r);
        ctx.lineTo(cx + r, cy - r);
      }
      ctx.stroke();
      break;
    }
    case 'rimshot': {
      const b = top - 3 * s, e = top + nh + 3 * s, a = 2 * s, o = 5 * s;
      ctx.lineWidth = 2 * s;
      ctx.beginPath();
      ctx.moveTo(x - a, b); ctx.lineTo(x - o, b); ctx.lineTo(x - o, e); ctx.lineTo(x - a, e);
      ctx.moveTo(x + nw + a, b); ctx.lineTo(x + nw + o, b); ctx.lineTo(x + nw + o, e); ctx.lineTo(x + nw + a, e);
      ctx.stroke();
      break;
    }
    case 'choke':
      ctx.fillRect(x + nw - 3 * s, top - 5 * s, 3 * s, nh + 10 * s);
      break;
  }
  ctx.globalAlpha = 1;
}

function lowerBound(notes: ChartNote[], ms: number) {
  let lo = 0, hi = notes.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (notes[mid].ms < ms) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function hexA(hex: string, a: number) {
  const v = parseInt(hex.slice(1), 16);
  return `rgba(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255},${a})`;
}
