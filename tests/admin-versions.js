// Test the real settings controller with Emby and fetch responses isolated.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const controls=new Map(), listeners=new Map();
const view={
    querySelector(selector){
        if(!controls.has(selector))controls.set(selector,{
            replaceChildren(){},querySelectorAll(){return [];},
            addEventListener(event,fn){listeners.set(selector+':'+event,fn);}
        });
        return controls.get(selector);
    },
    addEventListener(event,fn){listeners.set(event,fn);}
};
let response, requests=0;
const installed='2.4.3';
const api={getUrl:path=>path,accessToken:()=>'fixture',
    getJSON:async path=>path.endsWith('Jobs')?[]:path.endsWith('DashboardIntegration')?{CanRebuild:true,Message:'Dashboard loader is missing.'}:{Admin:true,PluginVersion:installed},
    getPluginConfiguration:async()=>({Active:'Keep all',Presets:'[]'})};
vm.runInNewContext(fs.readFileSync('source/settings.js','utf8'),{
    define:(_,factory)=>factory()(view),window:{MKVRemuxUI:{clearable:()=>false,el:()=>({})}},
    setInterval(){},clearInterval(){},Option:class{},ApiClient:api,
    fetch:async()=>{requests++;return response;}
});
(async()=>{
    listeners.get('viewshow')();
    await new Promise(setImmediate);
    const field=key=>view.querySelector('.'+key);
    assert.equal(field('runningVersion').textContent,installed);
    assert.equal(requests,0);
    response={status:204,ok:true,text:async()=>''};
    await listeners.get('.checkUpdate:click')();
    assert.match(field('updateStatus').textContent,/HTTP 204.*empty response/);
    assert.equal(field('runningVersion').textContent,installed);
    response={status:200,ok:true,text:async()=>JSON.stringify({Latest:'2.4.4',Installer:'1.1.6',Message:'Update available',Files:[],CanInstall:true})};
    await listeners.get('.checkUpdate:click')();
    assert.equal(field('latestVersion').hidden,false);
    assert.match(field('latestVersion').textContent,/2\.4\.4/);
    assert.equal(field('runningVersion').textContent,installed);
    assert.equal(field('installSlot').hidden,false);
    for(const latest of ['2.4.3','2.3.15']){
        response.text=async()=>JSON.stringify({Latest:latest,Installed:installed,CanInstall:true,Files:[]});
        await listeners.get('.checkUpdate:click')();assert.equal(field('installSlot').hidden,true);
    }
    response.text=async()=>'';
    await listeners.get('.checkUpdate:click')();
    assert.equal(field('installSlot').hidden,true);assert.equal(field('rebuildSlot').hidden,false);
    console.log('Offline current version, HTTP 204 feedback and successful version check passed.');
})().catch(error=>{console.error(error);process.exitCode=1;});
