const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('source/detail.js','utf8');
const selector={value:'copy',options:[],dispatchEvent(){this.changed=this.value;}};
const view={querySelector:()=>selector,controller:{currentItem:{Path:'/original'},_currentPlaybackMediaSources:[]}};
let checks=0,remaining,original;
const ui={error:async e=>e.message,get:async()=>{
    checks++;
    return {Removed:true,SourceId:checks===1?'copy':null,Remaining:remaining,OriginalId:original};
}};
const window={MKVRemuxUI:ui,addEventListener(){}};
vm.runInNewContext(source.replace("window.addEventListener('hashchange'","Object.assign(window,{afterCopyDeleted,middleName});window.addEventListener('hashchange'"),
    {window,Event:class{},setInterval(){},setTimeout:f=>setImmediate(f)});
async function deletion(type,selected,ids,first,expected){
    checks=0;remaining=ids;original=first;
    const all=['copy',...ids];
    selector.value=selected;selector.options=all.map(value=>({value}));
    view.controller._currentPlaybackMediaSources=all.map(Id=>({Id,Path:'/'+Id}));
    view.controller.refreshData=async()=>{
        selector.options=ids.map(value=>({value}));selector.value=ids[0];
    };
    const next=await window.afterCopyDeleted(view,{Id:'main',Type:type},{OriginalItemId:'main',Notice:'ticket'},selected,'/copy',()=>true);
    assert.equal(checks,2);assert.equal(selector.value,expected);assert.equal(next,expected);
}
(async()=>{
    for(const type of ['Movie','Episode']){
        await deletion(type,'copy',['other','main'],'main','main');
        await deletion(type,'other',['main','other'],'main','other');
        await deletion(type,'copy',['next'],null,'next');
    }
    const name='Clayface.2026.2160p.CHORTLE.remux.mkv';
    const measure=s=>[...s].reduce((n,c)=>n+(c==='m'?3:1),0);
    assert.equal(window.middleName(name,200,measure),name);
    for(let width=1;width<measure(name);width++){
        const short=window.middleName(name,width,measure);
        const [left,right]=short.split('…');
        assert(name.startsWith(left)&&name.endsWith(right)&&measure(short)<=width);
    }
    console.log('Delayed indexing, selected-copy fallback, preserved selection, and measured filename shortening passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
