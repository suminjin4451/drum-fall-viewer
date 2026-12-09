// 사용법: npm run dump -- public/samples/Drums.gp5 [더 많은 파일...]
// GP 파일마다 드럼 트랙, 재생 순서, 레인 매핑, 첫 노트들을 출력한다.
import fs from 'node:fs';
import path from 'node:path';
import { loadDrumChart } from '../src/core/load-node';
import { drumName, VARIANT_NAMES } from '../src/core/lanes';
import { percussionTracks } from '../src/core/extract';

for (const file of process.argv.slice(2)) {
  const { score, track, chart, playOrder } = loadDrumChart(new Uint8Array(fs.readFileSync(file)));
  console.log(`\n# ${path.basename(file)}  "${score.title}"  bars=${score.masterBars.length}  tracks=${score.tracks.length}`);
  console.log(`  재생 순서(마디, 1부터): ${playOrder.map(i => i + 1).join(' ')}`);
  console.log(`  드럼 트랙: ${percussionTracks(score).map(t => `#${t.index} ${t.name}`).join(', ') || '없음'}`);
  if (!track || !chart) continue;
  const bpms = [...new Set(chart.tempo.map(t => t.bpm))];
  console.log(`  템포: ${bpms.join(' → ')} bpm,  길이 ${(chart.durationMs / 1000).toFixed(1)}s,  노트 ${chart.notes.length}개 (옮김 ${chart.moved}, 합침 ${chart.merged})`);
  const mapLine = [...chart.mapping.map].sort((a, b) => a[0] - b[0]).map(([k, l]) => `${drumName(k)}(${k})→${l}`).join(', ');
  console.log(`  매핑: ${mapLine}`);
  if (chart.unmappedCounts.size) {
    console.log(`  매핑 안 됨: ${[...chart.unmappedCounts].map(([k, c]) => `${chart.names.get(k) ?? drumName(k)}(${k}) ${c}개`).join(', ')}`);
  }
  const variants = new Map<string, number>();
  for (const n of chart.notes) if (n.variant !== 'normal') variants.set(`${n.lane}:${VARIANT_NAMES[n.variant]}`, (variants.get(`${n.lane}:${VARIANT_NAMES[n.variant]}`) ?? 0) + 1);
  if (variants.size) console.log(`  주법: ${[...variants].map(([k, c]) => `${k} ${c}개`).join(', ')}`);
  const flags = (n: (typeof chart.notes)[number]) =>
    (n.ghost ? 'g' : '') + (n.accent ? '>' : '') + (n.grace ? '~' : '') + (n.variant !== 'normal' ? `(${VARIANT_NAMES[n.variant]})` : '');
  console.log('  첫 노트: ' + chart.notes.slice(0, 14).map(n => `${n.ms.toFixed(0)}ms ${n.lane}${flags(n)}`).join(' | '));
}
