import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const exec=promisify(execFile);

export async function render(job,signal){
  const dir=await mkdtemp(join(tmpdir(),'motion-'));
  const src=join(dir,'source'), out=join(dir,'output.mp4');
  let browser;
  const close=()=>browser?.close().catch(()=>{});
  try {
    signal.throwIfAborted();
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH || '/usr/bin/chromium',
      headless:true,timeout:15000,args:['--autoplay-policy=no-user-gesture-required','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
    signal.addEventListener('abort',close,{once:true});
    signal.throwIfAborted();
    const page=await browser.newPage({serviceWorkers:'block'});
    await page.route('**/*',route=>route.abort());
    await page.addScriptTag({path:fileURLToPath(new URL('./bundle.js',import.meta.url))});
    const bytes=await page.evaluate(input=>window.renderJob(input),job);
    await close();
    await writeFile(src,Buffer.from(bytes,'base64'));
    const opt={signal,timeout:30000};
    await exec('ffmpeg',['-nostdin','-v','error','-i',src,'-map','0:v:0','-map','0:a:0',
      '-t','40','-vf','fps=30','-c:v','libx264','-threads','2','-preset','ultrafast',
      '-pix_fmt','yuv420p','-crf','20','-maxrate','4500k','-bufsize','4500k',
      '-c:a','aac','-b:a','128k','-movflags','+faststart',out],opt);
    const {stdout}=await exec('ffprobe',['-v','error','-show_streams','-of','json',out],opt);
    const tracks=JSON.parse(stdout).streams;
    const v=tracks.find(t=>t.codec_type==='video');
    if (!v || v.width!==1080 || v.height!==1920 || !tracks.some(t=>t.codec_type==='audio') ||
        !(Math.abs(Number(v.duration)*1000-job.meta.plan.durationMs)<1200)) throw Error('MP4 validation failed');
    return await readFile(out);
  } finally {
    signal.removeEventListener('abort',close);
    await close();
    await rm(dir,{recursive:true,force:true});
  }
}
