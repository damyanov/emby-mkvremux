// Exercise the packaged preview with a delayed plan, including legacy presets.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('source/detail.js','utf8');
class Element {
    constructor(text=''){this.textContent=text;this.children=[];this.dataset={};this.style={};}
    setAttribute(){}
    append(child){this.children.push(child);child.parent=this;}
    remove(){this.parent.children=this.parent.children.filter(x=>x!==this);}
    replaceChildren(){this.children=[];}
    addEventListener(){}
}
const el=(p,tag,text='',cls='')=>{const e=new Element(text);e.cls=cls;p.append(e);return e;};
async function previewCase(type,preset,files,fail=false){
    const body=new Element(),footer=new Element(),dialog=new Element();dialog.open=true;
    let pending;
    const context={Presets:JSON.stringify([{name:'test',...preset}]),Active:'test',Options:{}};
    const ui={el,modal:()=>({d:dialog,h:new Element(),m:body,f:footer}),button:(p,t)=>el(p,'button',t),
        get:async route=>{
            if(route==='Context')return context;
            if(route.startsWith('List/'))return files.map((_,Id)=>({Id,Name:'File '+Id,SizeBytes:Id===0?19756849562:578*1024*1024}));
            const i=Number(route.split('/')[1]);
            if(!i)await new Promise(resolve=>{pending=resolve;});
            if(fail)throw Error('test failure');
            return {Tracks:files[i],Destination:'out'};
        },error:async e=>e.message};
    const window={MKVRemuxUI:ui,addEventListener(){}};
    const code=source.replace("window.addEventListener('hashchange'","window.preview=preview;window.presetTracks=presetTracks;window.addEventListener('hashchange'");
    vm.runInNewContext(code,{window,Intl,crypto:require('node:crypto').webcrypto,document:{querySelector:()=>null},setInterval(){}});
    const task=window.preview({Type:type,Id:1,Name:'example'});
    await new Promise(setImmediate);
    assert(body.children.some(e=>e.cls==='mkv-reading'));
    const list=body.children.find(e=>e.children.length&&e.children[0].children.length);
    const names=files.map((_,i)=>'File '+i+' · '+(i===0?'18.4 GiB':'578 MiB'));
    assert.deepEqual(list.children.map(row=>row.children[0].textContent),names);
    pending();await task;
    if(!fail)list.children.forEach((row,i)=>assert(row.children[0].textContent.startsWith(names[i]+' — ')));
    assert(!body.children.some(e=>e.cls==='mkv-reading'));
    if(fail)assert(body.children.some(e=>e.textContent.includes('Preview failed')));
    else assert(body.children.some(e=>e.textContent.includes('to remux')));
    return set=>Array.from(window.presetTracks(set,preset));
}
const track=(Id,Type,Language,Forced=false)=>({Id,Type,Language,Forced});
(async()=>{
    const preset={audio:'en,bg',subtitles:'en,bg'};
    const files=[[track(0,'video','und'),track(1,'audio','und'),track(2,'subtitles','de')],
                 [track(0,'audio','de'),track(1,'audio','en'),track(2,'subtitles','de'),track(3,'subtitles','fr')]];
    for(const type of ['Movie','Episode','Season']){
        const keep=await previewCase(type,preset,type==='Season'?files:[files[0]]);
        assert.deepEqual(keep(files[0]),[0,1,2]);
        assert.deepEqual(keep(files[1]),[1]);
        assert.deepEqual(keep([track(0,'audio','und'),track(1,'audio','de')]),[0]);
    }
    const explicit={...preset,keepUndAudio:false,keepOnlyTrack:false};
    const keep=await previewCase('Movie',explicit,files);
    assert.deepEqual(keep(files[0]),[0]);
    const noSubs=await previewCase('Movie',{...preset,subtitles:'none',forced:true},files);
    assert.deepEqual(noSubs([track(0,'audio','de'),track(1,'subtitles','bg',true)]),[0]);
    await previewCase('Movie',preset,files,true);
    console.log('Preset defaults, per-file exceptions and preview loading states passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
