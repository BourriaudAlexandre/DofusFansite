const { chromium } = require('playwright');
const fs = require('fs');
(async()=>{
 const list = JSON.parse(fs.readFileSync('list.json'));
 const jobs = []; for (const g of list) for (const v of ['b','w']) if (!fs.existsSync(`png/${g}${v}.png`)) jobs.push(`${g}${v}`);
 fs.mkdirSync('png',{recursive:true});
 const b=await chromium.launch({args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
 let i=0, done=0;
 async function worker(){
   const p=await b.newPage({viewport:{width:800,height:800}});
   await p.goto('http://localhost:8790/r.html');
   while(i<jobs.length){
     const j=jobs[i++];
     try{
       await p.evaluate(u=>window.show(u), 's/'+j+'.swf');
       await p.waitForTimeout(2500);
       await p.evaluate(()=>{const pl=document.querySelector('ruffle-player'); const m=pl&&pl.shadowRoot.querySelector('#hardware-acceleration-modal'); if(m) m.classList.add('hidden');});
       await p.waitForTimeout(150);
       await p.screenshot({path:`png/${j}.png`});
     }catch(e){ console.log('err',j,e.message.slice(0,80)); }
     if(++done%100===0) console.log(done,'/',jobs.length);
   }
 }
 await Promise.all([worker(),worker(),worker()]);
 await b.close(); console.log('fini', done);
})();
