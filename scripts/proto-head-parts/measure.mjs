// measure Parts' reach in head space, with pixi stubbed out
import { build } from 'esbuild';
const r = await build({ stdin: { contents: `import { PARTS_LIBRARY } from './src/app/mesh3d.js'; export { PARTS_LIBRARY };`, resolveDir: process.cwd() }, bundle: true, format: 'esm', write: false, platform: 'neutral', logLevel: 'silent', plugins: [{ name: 'stub', setup(b) { b.onResolve({ filter: /^pixi\.js$/ }, () => ({ path: 'pixi', namespace: 'stub' })); b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const Buffer=class{},BufferUsage={},Geometry=class{},Mesh=class{},Shader=class{},State={for2d:()=>({})},UniformGroup=class{},Texture={from:()=>({})},Container=class{},GlProgram=class{},Graphics=class{},Sprite=class{},TextureStyle=class{};' })); }}], loader: { '.png': 'dataurl', '.json': 'json' } });
const m = await import('data:text/javascript;base64,' + Buffer.from(r.outputFiles[0].text).toString('base64'));
const P = m.PARTS_LIBRARY;
for (const id of process.argv.slice(2)) {
  const groups = []; let max = [-9, -9, -9], min = [9, 9, 9];
  const fake = { surface(F, na, nb) { for (let i = 0; i <= na; i++) for (let j = 0; j <= nb; j++) { const p = F(Math.min(0.999, Math.max(0.001, i / na)), j / nb); for (let k = 0; k < 3; k++) { max[k] = Math.max(max[k], p[k]); min[k] = Math.min(min[k], p[k]); } } }, groups };
  P[id](fake);
  console.log(id, 'u', min[0].toFixed(2), max[0].toFixed(2), 'v ±', max[1].toFixed(2), 'w', min[2].toFixed(2), max[2].toFixed(2));
}
