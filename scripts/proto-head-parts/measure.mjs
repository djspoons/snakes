// measure Parts' reach in head space, with pixi stubbed out
import { build } from 'esbuild';
const r = await build({ stdin: { contents: `import { PARTS_LIBRARY } from './src/app/mesh3d.js'; export { PARTS_LIBRARY };`, resolveDir: process.cwd() }, bundle: true, format: 'esm', write: false, platform: 'neutral', logLevel: 'silent', plugins: [{ name: 'stub', setup(b) { b.onResolve({ filter: /^pixi\.js$/ }, () => ({ path: 'pixi', namespace: 'stub' })); b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const Buffer=class{},BufferUsage={},Geometry=class{},Mesh=class{},Shader=class{},State={for2d:()=>({})},UniformGroup=class{},Texture={from:()=>({})},Container=class{},GlProgram=class{},Graphics=class{},Sprite=class{},TextureStyle=class{};' })); }}], loader: { '.png': 'dataurl', '.json': 'json' } });
const m = await import('data:text/javascript;base64,' + Buffer.from(r.outputFiles[0].text).toString('base64'));
const P = m.PARTS_LIBRARY;
for (const id of process.argv.slice(2)) {
  const groups = []; let max = [-9, -9, -9], min = [9, 9, 9], open = { up: 0, out: 0 }, shut = { up: 0, out: 0 };
  // the mouth open: the upper head turned up by MOUTH_ANGLE about the hinge
  const A = (21 * Math.PI) / 180, HU = -1.1, HZ = 0.1;
  const fake = { surface(F, na, nb) { for (let i = 0; i <= na; i++) for (let j = 0; j <= nb; j++) { const p = F(Math.min(0.999, Math.max(0.001, i / na)), j / nb); for (let k = 0; k < 3; k++) { max[k] = Math.max(max[k], p[k]); min[k] = Math.min(min[k], p[k]); }
    shut.up = Math.max(shut.up, p[2]); shut.out = Math.max(shut.out, Math.hypot(p[0], p[1]));
    const du = p[0] - HU, dz = p[2] - HZ, u = HU + du * Math.cos(A) - dz * Math.sin(A), w = HZ + du * Math.sin(A) + dz * Math.cos(A);
    open.up = Math.max(open.up, w); open.out = Math.max(open.out, Math.hypot(u, p[1])); } }, groups };
  P[id](fake);
  console.log(id, 'shut up', shut.up.toFixed(2), 'out', shut.out.toFixed(2), '| open up', open.up.toFixed(2), 'out', open.out.toFixed(2));
}
