import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { mkdir, writeFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
const base=process.env.AUDIO_LAB_BASE_URL||'http://127.0.0.1:5200';
const folder=resolve(process.env.STEMIFY_BENCHMARK_RESULTS||'experiments/results/vocal-quality');await mkdir(folder,{recursive:true});
const sources=resolve(process.env.STEMIFY_BENCHMARK_INPUTS||folder);
const candidates=(await readdir(sources)).filter(x=>x.endsWith('-mix.wav')).sort();
const args=process.argv.slice(2),mode=args[0]||'desktop';
assert.ok(['desktop','phone'].includes(mode));
const cases=args[1]?[resolve(args[1])]:candidates.map(x=>join(sources,x));
assert.ok(cases.length, 'Supply an audio file or prepare the reference mixtures first.');
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
 const {defaultBrowserType:_,...pixel}=devices['Pixel 7'];
 const context=await browser.newContext(mode==='phone'?{...pixel,acceptDownloads:true}:{viewport:{width:1440,height:1000},acceptDownloads:true});
 await context.addInitScript(phone=>{Object.defineProperty(navigator,'deviceMemory',{value:phone?4:8});if(phone)Object.defineProperty(navigator,'gpu',{value:undefined});},mode==='phone');
 const page=await context.newPage(),errors=[],transmissions=[];
 page.on('dialog',dialog=>dialog.accept());
 page.on('crash',()=>console.log('BENCHMARK RENDERER CRASHED'));
 page.on('console',message=>{if(message.type()==='error')console.log('Browser error: '+message.text().slice(0,400));});
 page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(!['GET','HEAD'].includes(r.method()))transmissions.push(r.url());});

 const reports=[];
 for(const input of cases){
  const name=input.split(/[\\/]/).at(-1).replace(/\.(wav|mp3)$/i,'');
  console.log(`${mode}/${name}: starting`);
  await page.goto(base+'/?benchmark='+Date.now()+'#vocals');
  if(mode==='desktop')await page.getByLabel('Processing mode',{exact:true}).selectOption('webgpu');
  await page.getByLabel('Choose audio file',{exact:true}).setInputFiles(input);
  if(mode==='phone')assert.equal(await page.getByLabel('Processing mode',{exact:true}).count(),0);
  if(await page.getByRole('alertdialog').count())await page.getByRole('button',{name:'Discard changes',exact:true}).click();
  const started=Date.now();await page.getByRole('button',{name:'Remove vocals',exact:true}).click();
  await page.getByRole('status',{name:'Processing status'}).waitFor();
  await page.screenshot({path:join(folder,`${name}-${mode}-processing.png`),fullPage:true});
  const timer=setInterval(async()=>{try{console.log(`${mode}/${name}: ${await page.getByRole('status',{name:'Processing status'}).innerText({timeout:1000})}`);}catch{}},15000);
  try{
   await page.waitForFunction(()=>document.querySelector('.mixer-card,.notice[role=alert]'),null,{timeout:1200000});
   if(await page.locator('.notice[role=alert]').count())throw Error(await page.locator('.notice[role=alert]').innerText());
  }finally{clearInterval(timer);}
  const mixer=page.locator('.mixer-card'),metrics=JSON.parse(await mixer.getAttribute('data-metrics'));
  assert.equal(metrics.modelSha256,'ce74ef3b6a6024ce44211a07be9cf8bc6d87728cc852a68ab34eb8e58cde9c8b');assert.equal(metrics.overlap,.25);assert.equal(Number(await mixer.getAttribute('data-sample-rate')),44100);
  const outputs=[];
  for(const stem of ['Vocals','Instrumental']){
   const saving=page.waitForEvent('download');await page.getByRole('button',{name:'Download '+stem,exact:true}).click();
   const path=join(folder,`${name}-${mode}-${stem.toLowerCase()}.wav`);await(await saving).saveAs(path);outputs.push({stem,path});
  }
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.screenshot({path:join(folder,`${name}-${mode}-result.png`),fullPage:true});
  const report={baseUrl:base,mode,input,metrics,samples:Number(await mixer.getAttribute('data-sample-count')),sampleRate:44100,wallSeconds:(Date.now()-started)/1000,outputs,errors:[...errors],transmissions:[...transmissions],physicalPhone:false};
  assert.deepEqual(errors,[]);assert.deepEqual(transmissions,[]);reports.push(report);
  await writeFile(join(folder,`${name}-${mode}.json`),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
 }
 await writeFile(join(folder,`${mode}-runs.json`),JSON.stringify(reports,null,2));
}finally{await browser.close();}
