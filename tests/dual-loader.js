const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const dashboard=fs.readFileSync('mkvremux-2.4.0.js','utf8');
const userscript=fs.readFileSync('dist/MKVRemux.user.js','utf8');
for(const order of [[dashboard,userscript],[userscript,dashboard]]){
    let timers=0,listeners=0,styles=0;
    const window={ApiClient:{getCurrentUserId(){},getUrl(){}},addEventListener(){listeners++;}};
    const context=vm.createContext({window,setInterval(){timers++;},
        document:{head:{append(){styles++;}},createElement(){return {};}}});
    for(const source of order)vm.runInContext(source,context);
    assert.deepEqual([timers,listeners,styles],[1,1,1]);
}
console.log('Both dashboard/userscript load orders initialize the detail UI once.');
