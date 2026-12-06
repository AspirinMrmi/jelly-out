import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const outDir = resolve(rootDir, 'dist-wx');

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

cpSync(resolve(rootDir, 'wx-template'), outDir, { recursive: true });

await build({
  entryPoints: [resolve(rootDir, 'src/wxEntry.ts')],
  bundle: true,
  outfile: resolve(outDir, 'game.js'),
  format: 'iife',
  target: 'es2020',
  minify: true,
  charset: 'utf8',
});

const bytes = statSync(resolve(outDir, 'game.js')).size;
const kb = (bytes / 1024).toFixed(1);
console.log(`✅ 微信小游戏包构建成功 -> dist-wx/game.js (${kb} KB / 4096 KB 首包上限)`);
