import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try {
  for (const width of [360,1260]) for (const overflow of [false,true]) {
    const page=await browser.newPage({offline:true,viewport:{width,height:800}});
    page.setDefaultTimeout(3000);
    const late='Whānau practice for the annual community gathering and school performance';
    const names=['Ō Wairoa','School'];
    if (overflow) names.push(...Array.from({length:12},(_,i)=>`Practice version ${i+1}`),late);
    const selected=overflow ? late : names[0];
    const waiata=[{id:'w',name:'Te Awa',versions:names,review:'Current',visibility:'Public'},
      ...names.map((versionName,i)=>({id:`v${i}`,name:'Te Awa',versionName,parents:['Te Awa'],parentIds:['w'],review:'Draft',visibility:'Draft'}))];
    const fields={'Version Name':selected,Source:'Practice booklet',Kaupapa:'Whānau practice',Kupu:'',Translation:'',Meaning:'',Notes:'',Groups:[],'Website Description':''};
    await page.route('**/*',route=>{
      const path=new URL(route.request().url()).pathname;
      if (!path.startsWith('/api/')) return route.fulfill({path:'public'+(path==='/'?'/index.html':path)});
      if (path==='/api/resources') return route.fulfill({json:{actor:{email:'editor@example.org',role:'editor'},resources:[]}});
      if (path==='/api/catalog') return route.fulfill({json:{waiata,groups:[]}});
      return route.fulfill({json:{...waiata.find(row=>row.versionName===selected),kind:'Version',status:'Draft',revision:'r1',groups:[],fields,current:fields}});
    });
    await page.goto('https://fixture.invalid/');
    const button=name=>page.getByRole('button',{name,exact:true});
    for (const name of ['Waiata',selected,`Open ${selected}`]) await button(name).click();
    const box=name=>page.getByLabel(name,{exact:true}).boundingBox();
    await page.getByLabel('Kupu',{exact:true}).waitFor();
    if (overflow) {
      const strip=page.getByRole('group',{name:'Waiata pages'});
      assert.ok(await strip.evaluate(el=>el.scrollWidth>el.clientWidth),`Expected overflow at ${width}px`);
      const bounds=await strip.boundingBox();
      const tab=await strip.getByRole('button',{name:late,exact:true,pressed:true}).boundingBox();
      assert.ok(tab.x>=bounds.x-1 && tab.x+tab.width<=bounds.x+bounds.width+1,
        `Active tab [${tab.x}, ${tab.x+tab.width}] outside strip [${bounds.x}, ${bounds.x+bounds.width}] at ${width}px`);
      console.log(width,'B2 version strip passed');
      continue;
    }
    assert.equal(await page.locator('#record-badge').innerText(),'Draft · Website draft');
    assert.equal(await page.locator('#record-content .sticky-actions .state').innerText(),'Draft · No unsaved changes');
    await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));
    const first=await box('Version Name'), source=await box('Source'), kupu=await box('Kupu');
    const save=await button('Save draft').boundingBox(), submit=await button('Submit for review').boundingBox();
    assert.ok(first.y+first.height<save.y && save.y+save.height<=800,`First field must be visible above Save at ${width}px; got ${first.y}, ${save.y}`);
    assert.equal(save.y,submit.y);
    assert.equal(save.height,submit.height);
    assert.ok(kupu.height>=300);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    if (width>880) {
      assert.equal(first.y,source.y);
      assert.ok(kupu.y<save.y);
      await page.getByText('On this page',{exact:true}).waitFor();
    } else {
      assert.ok(source.y>first.y);
      await page.getByText('Jump to section',{exact:true}).click();
      await page.getByRole('link',{name:'Words',exact:true}).click();
    }
    assert.equal(await button('Duplicate').count(),0);
    await page.getByText(/^(⋯\s*)?More$/).click();
    await button('Duplicate').waitFor();
    console.log(width,'B2 layout passed');
  }
} finally { await browser.close(); }
