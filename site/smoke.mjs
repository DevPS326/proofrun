import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
try{
 const page=await browser.newPage({viewport:{width:1280,height:960}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto(process.env.DEMO_URL??'http://127.0.0.1:8000',{waitUntil:'networkidle'});
 await page.waitForFunction(()=>document.body.dataset.ready==='true');
 assert.equal(await page.locator('#trials tr').count(),100);
 await page.locator('#mode').selectOption('ungated');await page.locator('#outcome').selectOption('false');
 assert.equal(await page.locator('#trials tr').count(),2);
 await page.locator('#mode').selectOption('gate');assert.equal(await page.locator('#trials tr').count(),0);
 await page.locator('#steps button').nth(5).click();assert.equal(await page.locator('#stepStatus').textContent(),'VERIFIED');
 assert.match(await page.locator('#stepOutput').textContent(),/assertion fail before, pass after/);
 assert.equal(errors.length,0,errors.join('\n'));
 console.log(JSON.stringify({trials:100,ungatedFalseClaims:2,gatedFalseClaims:0,replayVerdict:'VERIFIED',pageErrors:errors}));
 await page.screenshot({path:'proofrun-browser-demo.png',fullPage:true});
}finally{await browser.close()}
