const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
async function run(scan){
    let refreshes=0;
    const calls=[],timers=[];
    const select={offsetWidth:100,options:[{value:'original'}]};
    const view={isConnected:true,querySelector:()=>select,controller:{currentItem:{Id:'1'},async refreshData(){
        refreshes++;select.options.push({value:'new'});
    }}};
    const get=async route=>{
        calls.push(route);
        if(calls.length===1)return {Scanning:scan};

        return {Scanning:scan,SourceId:'new'};
    };
    const window={MKVRemuxUI:{get},addEventListener(){}};
    const code=fs.readFileSync('source/detail.js','utf8').replace("window.addEventListener('hashchange'","window.watchVersion=watchVersion;window.addEventListener('hashchange'");
    vm.runInNewContext(code,{window,ApiClient:{serverId:()=>1,getCurrentUserId:()=>2},
        location:{hash:'#/item?id=1'},document:{createElement:()=>{throw Error("Unexpected indexing banner");}},setInterval(){},
        setTimeout(fn,delay){timers.push({fn,delay});},URLSearchParams});
    window.watchVersion(view,{offsetWidth:100,after(){}},'1','ticket');
    await new Promise(setImmediate);
    assert.equal(timers.length,1);
    assert.equal(timers[0].delay,scan?1500:2500);
    const poll=timers.shift().fn();
    assert.equal(calls[1],'IndexedVersion/1/ticket');
    await poll;
    assert.equal(refreshes,1);assert.equal(timers.length,0);
}
Promise.all([run(true),run(false)]).catch(e=>{console.error(e);process.exitCode=1;});
