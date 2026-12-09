import { defineConfig } from 'vite';
import { alphaTab } from '@coderline/alphatab-vite';

export default defineConfig({
  // GitHub Pages 프로젝트 사이트는 /저장소이름/ 아래에서 열린다. 배포 워크플로가 BASE_PATH로 넘겨 준다.
  base: process.env.BASE_PATH || '/',
  plugins: [alphaTab()],
});
