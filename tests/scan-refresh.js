const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
async function run(scan){
    let refreshes=0,removed=false,wake;
    const calls=[],timers=[];
    const label={style:{},setAttribute(){},remove(){removed=true;}};
    const select={offsetWidth:100,options:[{value:'original'}]};
    const view={isConnected:true,querySelector:()=>select,controller:{currentItem:{Id:'1'},async refreshData(){
        refreshes++;select.options.push({value:'new'});
    }}};
    const get=async route=>{
        calls.push(route);
        if(calls.length===1)return {Scanning:scan};
        if(scan)await new Promise(resolve=>{wake=resolve;});
        return {SourceId:'new'};
    };
    const window={MKVRemuxUI:{get},addEventListener(){}};
    const code=fs.readFileSync('source/detail.js','utf8').replace("window.addEventListener('hashchange'","window.watchVersion=watchVersion;window.addEventListener('hashchange'");
    vm.runInNewContext(code,{window,ApiClient:{serverId:()=>1,getCurrentUserId:()=>2},
        location:{hash:'#/item?id=1'},document:{createElement:()=>label},setInterval(){},
        setTimeout(fn,delay){timers.push({fn,delay});},URLSearchParams});
    window.watchVersion(view,{offsetWidth:100,after(){}},'1','ticket');
    await new Promise(setImmediate);
    assert.equal(label.textContent,'Copy saved · updating version list…');
    assert.equal(timers.length,1);
    assert.equal(timers[0].delay,scan?0:2500);
    const poll=timers.shift().fn();
    if(scan){assert(calls[1].endsWith('?Wait=true'));wake();}
    await poll;
    assert.equal(refreshes,1);assert(removed);assert.equal(timers.length,0);
}
Promise.all([run(true),run(false)]).catch(e=>{console.error(e);process.exitCode=1;});
