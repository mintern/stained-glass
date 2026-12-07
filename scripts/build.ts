// Build: bundle src/main.ts -> dist/app.js. With --serve: watch + local server.
import * as esbuild from 'esbuild';

const serve = process.argv.includes('--serve');
const opts: esbuild.BuildOptions = {
  entryPoints: ['src/main.ts'],
  bundle: true,
  format: 'esm',
  target: 'es2022',
  outfile: 'dist/app.js',
  sourcemap: true,
  logLevel: 'info',
};

if (serve) {
  const ctx = await esbuild.context(opts);
  await ctx.watch();
  const port = Number(process.env.PORT ?? 8000);
  const { hosts } = await ctx.serve({ servedir: '.', port });
  console.log(`\n  Stained Glass Designer: http://${hosts[0] === '0.0.0.0' ? 'localhost' : hosts[0]}:${port}/\n`);
} else {
  await esbuild.build(opts);
}
