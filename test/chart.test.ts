import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildLaneMapping } from '../src/core/lanes';
import { loadDrumChart } from '../src/core/load-node';

const load = (name: string) => loadDrumChart(new Uint8Array(fs.readFileSync(`public/samples/${name}`)));

describe('GP 파일 읽기', () => {
  it('GP5 드럼 트랙을 레인 노트로 바꾼다', () => {
    const { track, chart } = load('Drums.gp5');
    expect(track?.name).toBe('Drums');
    expect(chart!.notes.length).toBeGreaterThan(200);
    expect(chart!.unmappedCounts.size).toBe(0);
    // 시간 순서
    for (let i = 1; i < chart!.notes.length; i++) expect(chart!.notes[i].ms).toBeGreaterThanOrEqual(chart!.notes[i - 1].ms);
  });

  it('GPX(GP6) 전곡에서 드럼 트랙과 템포 변화를 읽는다', () => {
    const { track, chart } = load('full-song.gpx');
    expect(track?.name).toBe('Jukka');
    expect(new Set(chart!.tempo.map(t => t.bpm)).size).toBeGreaterThan(1);
    expect(chart!.notes.some(n => n.ghost)).toBe(true);
    expect(chart!.notes.some(n => n.lane === 'LP')).toBe(true);
  });

  it('반복과 다른 엔딩을 실제 연주 순서로 펼친다 (GP5와 GPX가 같다)', () => {
    const expected = [1, 2, 1, 3, 4, 1, 2, 1, 5];
    expect(load('repeat-close-alternate-endings.gp5').playOrder.map(i => i + 1)).toEqual(expected);
    expect(load('repeat-close-alternate-endings.gpx').playOrder.map(i => i + 1)).toEqual(expected);
  });

  it('다 카포 점프를 따른다', () => {
    const order = load('directions.gp5').playOrder.map(i => i + 1);
    expect(order.slice(0, 12)).toEqual([1, 2, 3, 4, 5, 6, 1, 2, 3, 4, 5, 6]);
  });
});

describe('주법 구분', () => {
  // drum-tabs.gp: GP7 드럼 주법이 하나씩 들어 있는 파일
  const tabs = load('drum-tabs.gp').chart!;
  const byId = (id: number) => tabs.notes.filter(n => n.id === id).map(n => `${n.lane}:${n.variant}`);

  it('하이햇 닫힘 / 하프 오픈 / 열림 / 페달', () => {
    expect(byId(42)).toEqual(['HH:normal']);
    expect(byId(92)).toEqual(['HH:half']); // 소리는 열린 하이햇(46)이지만 하프 오픈으로 보인다
    expect(byId(46)).toEqual(['HH:open']);
    expect(byId(44)).toEqual(['LP:normal']);
  });

  it('라이드 기본 / 벨 / 엣지 / 초크', () => {
    expect(byId(51)).toEqual(['RD:normal']);
    expect(byId(53)).toEqual(['RD:bell']);
    expect(byId(93)).toEqual(['RD:edge']);
    expect(byId(94)).toEqual(['RD:choke']);
  });

  it('스네어 림샷 / 사이드스틱, 심벌 초크', () => {
    expect(byId(91)).toEqual(['SD:rimshot']);
    expect(byId(37)).toEqual(['SD:sidestick']);
    expect(byId(95)).toEqual(['LC:choke']);
  });

  it('라이드 벨·스네어 소리로 재생되는 다른 타악기는 드럼 레인에 넣지 않는다', () => {
    for (const id of [83, 84, 33, 34, 30]) expect(byId(id)).toEqual([]); // 징글벨, 벨 트리, 메트로놈 2개, 리버스 심벌
    expect(tabs.unmappedCounts.has(84)).toBe(true);
    expect(tabs.names.get(84)).toBe('Bell Tree');
  });

  it('GPX의 라이드2 벨과 GP5의 열린 하이햇을 읽는다', () => {
    expect(load('full-song.gpx').chart!.notes.filter(n => n.variant === 'bell').length).toBe(43);
    expect(load('Drums.gp5').chart!.notes.filter(n => n.variant === 'open').length).toBe(32);
  });
});

describe('레인 매핑', () => {
  it('탐 4개는 높은 순서대로 HT / LT / FT / FT', () => {
    const { map } = buildLaneMapping([47, 45, 43, 41]);
    expect([47, 45, 43, 41].map(k => map.get(k))).toEqual(['HT', 'LT', 'FT', 'FT']);
  });

  it('탐 2개가 같은 기본 레인이면 나눠 놓는다', () => {
    const { map } = buildLaneMapping([48, 50]);
    expect(new Set([map.get(48), map.get(50)]).size).toBe(2);
  });

  it('크래시가 하나면 오른쪽, 둘이면 왼쪽/오른쪽', () => {
    expect(buildLaneMapping([57]).map.get(57)).toBe('CY');
    const two = buildLaneMapping([49, 57]).map;
    expect([two.get(49), two.get(57)]).toEqual(['LC', 'CY']);
  });
});
