// 레인 정의와 GM 퍼커션(MIDI 번호) → 레인 기본 매핑

export type LaneId = 'LC' | 'HH' | 'LP' | 'SD' | 'HT' | 'BD' | 'LT' | 'FT' | 'CY' | 'RD';

export interface LaneDef {
  id: LaneId;
  label: string;
  /** 상대 너비 (BD는 넓게) */
  width: number;
}

/** 화면 왼쪽부터의 순서 */
export const LANES: LaneDef[] = [
  { id: 'LC', label: 'L.CYM', width: 1 },
  { id: 'HH', label: 'HH', width: 1 },
  { id: 'LP', label: 'PEDAL', width: 1 },
  { id: 'SD', label: 'SNARE', width: 1.1 },
  { id: 'HT', label: 'TOM1', width: 1 },
  { id: 'BD', label: 'KICK', width: 1.4 },
  { id: 'LT', label: 'TOM2', width: 1 },
  { id: 'FT', label: 'FLOOR', width: 1 },
  { id: 'CY', label: 'CYM', width: 1 },
  { id: 'RD', label: 'RIDE', width: 1 },
];

export type PaletteId = 'gitadora' | 'family';

export const PALETTES: Record<PaletteId, { name: string; colors: Record<LaneId, string> }> = {
  // 기타도라 드럼의 레인별 색 계열을 따른 구성 (색 값은 직접 고름)
  gitadora: {
    name: '레인 컬러',
    colors: {
      LC: '#ff5aa8', // 분홍
      HH: '#3f9cf5', // 파랑
      LP: '#d75ce6', // 자홍
      SD: '#ffd21f', // 노랑
      HT: '#3fcf4f', // 초록
      BD: '#9a5cff', // 보라
      LT: '#ff4040', // 빨강
      FT: '#ff8a1f', // 주황
      CY: '#4fd8ff', // 하늘
      RD: '#86a9ff', // 연파랑
    },
  },
  // 처음 만든 악기 계열별 구성 (심벌=금색, 탐=초록 계열)
  family: {
    name: '악기 계열별',
    colors: {
      LC: '#e8b44a', HH: '#4fc3d9', LP: '#9b8cf0', SD: '#f2f2f2', HT: '#7ed37a',
      BD: '#7a5cff', LT: '#55b56a', FT: '#3b9466', CY: '#f0c95a', RD: '#d9a03f',
    },
  },
};

export const LANE_INDEX: Record<LaneId, number> = Object.fromEntries(
  LANES.map((l, i) => [l.id, i]),
) as Record<LaneId, number>;

/** 주법. 같은 레인 안에서 노트 모양으로 구분한다. */
export type Variant = 'normal' | 'open' | 'half' | 'bell' | 'edge' | 'rimshot' | 'sidestick' | 'choke';

export const VARIANT_NAMES: Record<Variant, string> = {
  normal: '기본', open: '열림', half: '하프 오픈', bell: '벨', edge: '엣지',
  rimshot: '림샷', sidestick: '사이드스틱', choke: '초크',
};

/**
 * Guitar Pro 6·7 전용 주법 번호 → 레인 매핑에 쓸 기준 GM 번호.
 * (GP 주법 번호 35~59 대부분은 GM 번호와 같다)
 */
const GP_BASE: Record<number, number> = {
  91: 38, // Snare (rim shot)
  92: 42, // Hi-Hat (half)
  93: 51, // Ride (edge)
  94: 51, // Ride (choke)
  95: 55, // Splash (choke)
  96: 52, // China (choke)
  97: 49, // Crash high (choke)
  98: 57, // Crash medium (choke)
  126: 59, // Ride (middle) 2
  127: 59, // Ride (bell) 2
  29: 59, // Ride (choke) 2
  31: 37, // Sticks (side stick 2)
};

/** 음표 머리·기법 기호가 없을 때 주법 번호로 정하는 주법 */
const ID_VARIANT: Record<number, Variant> = {
  46: 'open', 92: 'half', 53: 'bell', 127: 'bell', 91: 'rimshot', 37: 'sidestick', 31: 'sidestick',
  93: 'edge', 94: 'choke', 95: 'choke', 96: 'choke', 97: 'choke', 98: 'choke', 29: 'choke',
};

// alphaTab MusicFontSymbol 값
const SYM = {
  NoteheadCircleX: 57523,
  NoteheadCircleSlash: 57591,
  NoteheadDiamondWhite: 57565,
  ArticStaccatoAbove: 58530,
  PictEdgeOfCymbal: 59177,
};

export const baseKeyOf = (id: number) => GP_BASE[id] ?? id;

/**
 * 주법 판단. GP 파일의 주법 정보(음표 머리, 기법 기호)를 먼저 보고, 없으면 주법 번호로 정한다.
 * 악보에서 열린 하이햇은 원 안 X 머리, 하프 오픈은 원에 사선, 벨·림샷은 마름모 머리, 초크는 스타카토 기호로 쓴다.
 */
export function variantOf(
  id: number,
  art?: { elementType: string; noteHeadDefault: number; techniqueSymbol: number } | null,
): Variant {
  if (art) {
    if (art.techniqueSymbol === SYM.ArticStaccatoAbove) return 'choke';
    if (art.techniqueSymbol === SYM.PictEdgeOfCymbal) return 'edge';
    if (art.noteHeadDefault === SYM.NoteheadCircleSlash) return 'half';
    if (art.noteHeadDefault === SYM.NoteheadCircleX) return 'open';
    if (art.noteHeadDefault === SYM.NoteheadDiamondWhite) return /snare/i.test(art.elementType) ? 'rimshot' : 'bell';
  }
  return ID_VARIANT[id] ?? 'normal';
}

/** GM 탐 번호 (높은 음 → 낮은 음) */
export const TOMS = [50, 48, 47, 45, 43, 41] as const;
const TOM_DEFAULT: Record<number, LaneId> = { 50: 'HT', 48: 'HT', 47: 'LT', 45: 'LT', 43: 'FT', 41: 'FT' };

const CRASHES = [49, 57] as const;

/** 탐/크래시 이외의 고정 매핑 */
const FIXED: Record<number, LaneId> = {
  // 킥
  35: 'BD', 36: 'BD',
  // 스네어 (사이드스틱 37, 일렉 스네어 40, 핸드클랩 39)
  37: 'SD', 38: 'SD', 39: 'SD', 40: 'SD',
  // 하이햇: 닫힘 42 / 페달 44 / 열림 46
  42: 'HH', 44: 'LP', 46: 'HH',
  // 라이드: 51, 벨 53, 라이드2 59
  51: 'RD', 53: 'RD', 59: 'RD',
  // 차이나 52, 스플래시 55
  52: 'CY', 55: 'LC',
  // 탬버린 54, 카우벨 56 → 라이드 레인 근처에 두지 않고 매핑 안 함
};

export interface LaneMapping {
  map: Map<number, LaneId>;
  /** 레인에 넣지 못한 MIDI 번호 */
  unmapped: Set<number>;
}

/**
 * 곡에서 실제로 쓰인 MIDI 번호를 보고 매핑을 만든다.
 * - 탐: 쓰인 탐이 3개 이하면 높은 순서대로 HT/LT/FT에 고르게 배치
 * - 크래시: 하나만 쓰면 오른쪽(CY), 둘 다 쓰면 49 → 왼쪽(LC), 57 → 오른쪽(CY)
 */
export function buildLaneMapping(usedKeys: Iterable<number>): LaneMapping {
  const used = new Set(usedKeys);
  const map = new Map<number, LaneId>();
  const unmapped = new Set<number>();

  // 탐
  const usedToms = TOMS.filter(t => used.has(t));
  if (usedToms.length === 3) {
    usedToms.forEach((t, i) => map.set(t, (['HT', 'LT', 'FT'] as const)[i]));
  } else if (usedToms.length === 2) {
    const [a, b] = usedToms;
    const la = TOM_DEFAULT[a], lb = TOM_DEFAULT[b];
    if (la !== lb) {
      map.set(a, la);
      map.set(b, lb);
    } else if (la === 'FT') {
      map.set(a, 'LT');
      map.set(b, 'FT');
    } else {
      map.set(a, 'HT');
      map.set(b, 'LT');
    }
  } else if (usedToms.length > 3) {
    // 4개 이상이면 높은 순서대로 세 덩어리로 나눈다: 4개 → 1/1/2, 5개 → 2/1/2, 6개 → 2/2/2
    const sizes = usedToms.length === 4 ? [1, 1, 2] : usedToms.length === 5 ? [2, 1, 2] : [2, 2, 2];
    let idx = 0;
    sizes.forEach((size, lane) => {
      for (let k = 0; k < size; k++) map.set(usedToms[idx++], (['HT', 'LT', 'FT'] as const)[lane]);
    });
  } else {
    for (const t of usedToms) map.set(t, TOM_DEFAULT[t]);
  }

  // 크래시
  const usedCrashes = CRASHES.filter(c => used.has(c));
  if (usedCrashes.length === 1) map.set(usedCrashes[0], 'CY');
  else if (usedCrashes.length === 2) {
    map.set(49, 'LC');
    map.set(57, 'CY');
  }

  for (const k of used) {
    if (map.has(k)) continue;
    const lane = FIXED[k];
    if (lane) map.set(k, lane);
    else unmapped.add(k);
  }
  return { map, unmapped };
}

/** GM 퍼커션 이름 (표시용, 자주 쓰는 것만) */
export const GM_DRUM_NAMES: Record<number, string> = {
  35: 'Kick 2', 36: 'Kick', 37: 'Side Stick', 38: 'Snare', 39: 'Hand Clap', 40: 'Snare 2',
  41: 'Floor Tom 2', 42: 'Hi-Hat Closed', 43: 'Floor Tom 1', 44: 'Hi-Hat Pedal', 45: 'Low Tom',
  46: 'Hi-Hat Open', 47: 'Mid Tom', 48: 'High Tom 2', 49: 'Crash 1', 50: 'High Tom 1',
  51: 'Ride', 52: 'China', 53: 'Ride Bell', 54: 'Tambourine', 55: 'Splash', 56: 'Cowbell',
  57: 'Crash 2', 59: 'Ride 2',
};

export const drumName = (key: number) => GM_DRUM_NAMES[key] ?? `MIDI ${key}`;
