// One command, `bun run demo`, builds a static page that plays the checked-in sample recordings: web/dist/playback-demo/.
// It needs no server; any static host (or `python3 -m http.server` in that folder) can serve it.
import {cpSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';

const out='dist/playback-demo';
rmSync(out,{recursive:true,force:true});mkdirSync(out,{recursive:true});
const built=await Bun.build({entrypoints:['app.tsx'],outdir:out,naming:'app.js',minify:true});
if(!built.success){for(const m of built.logs)console.error(m);process.exit(1);}
// the page opens straight on the playback view; every URL in it is relative
const page=readFileSync('index.html','utf8').replace('<title>Lanes</title>','<title>Lane playback</title>\n<meta name="fmlanes-page" content="playback">');
writeFileSync(`${out}/index.html`,page);
for(const path of ['fonts','recordings','manifest.webmanifest'])cpSync(path,`${out}/${path}`,{recursive:true});
console.log(`built ${out}/index.html`);
