/* MKVRemux shared controls. Loaded in Emby Web or from the settings page. */
(function(){
'use strict';
if(window.MKVRemuxUI)return;
const api=()=>window.ApiClient;
const get=route=>api().getJSON(api().getUrl('MKVRemux/'+route));
const post=(route,body)=>api().ajax({type:'POST',url:api().getUrl('MKVRemux/'+route),dataType:'json',contentType:'application/json',data:JSON.stringify(body)});
async function error(e){
    let detail=e?.message||'';
    if(typeof e?.text==='function'){const body=await e.text().catch(()=>'');try{const v=JSON.parse(body);detail=v.ResponseStatus?.Message||v.Message||detail;}catch{if(!body.startsWith('<'))detail=body.slice(0,1200);}}
    return [e?.status?'HTTP '+e.status:'',detail||e?.statusText].filter(Boolean).join(' · ')||'Request failed.';
}
function el(p,t,v='',cls=''){const e=document.createElement(t);e.textContent=v;e.className=cls;p.append(e);return e;}
function button(p,t,fn,primary=false){const b=el(p,'button',t,'raised emby-button'+(primary?' button-submit':''));b.type='button';b.onclick=fn;return b;}
function modal(title){
    const d=el(document.body,'dialog','','mkv-dialog'),h=el(d,'header'),m=el(d,'main'),f=el(d,'footer');
    d.setAttribute('aria-label',title);const rgb=getComputedStyle(document.body).color.match(/\d+/g);if(rgb&&Number(rgb[0])>145)d.style.colorScheme='dark';el(h,'h2',title);
    d.onclose=()=>d.remove();let down=false;
    const outside=e=>{const r=d.getBoundingClientRect();return e.target===d&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom);};
    d.onpointerdown=e=>down=outside(e);d.onclick=e=>{if(down&&outside(e)&&!d.hasAttribute('aria-busy'))d.close();down=false;};
    d.addEventListener('cancel',e=>{if(d.hasAttribute('aria-busy'))e.preventDefault();});
    d.showModal();return {d,h,m,f};
}
// A settings field has one visible control and one hit target inside the dialog's scroll area.
function settingsField(parent,tag,label){
    const wrapper=el(parent,'div','',tag==='select'?'selectContainer':'inputContainer');
    const caption=el(wrapper,'label',label);
    const control=el(wrapper,tag,'','mkv-field');
    control.id='mkv-field-'+(++fieldSequence);caption.htmlFor=control.id;
    return control;
}
let fieldSequence=0;
function field(parent,tag,kind,label){
    const type='emby-'+kind, node=document.createElement(tag,{is:type});
    node.setAttribute('is',type);
    if(label)node.setAttribute('label',label);
    parent.append(node);return node;
}
function input(parent,label){
    if(parent.closest('.mkv-settings'))return settingsField(parent,'input',label);
    const wrap=el(parent,'div','','inputContainer');
    const node=field(wrap,'input','input',label);return node;
}
async function loadFields(){
    if(!window.Emby?.importModule)return;
    await Promise.all(['emby-input','emby-select','emby-checkbox'].filter(name=>!customElements.get(name)).map(name=>Emby.importModule('./modules/emby-elements/'+name+'/'+name+'.js')));
}
function checkbox(p,label,value,onChange){
    if(p.closest('.mkv-settings')){
        const labelRow=el(p,'label','','mkv-setting-check');
        const box=el(labelRow,'input');box.type='checkbox';box.checked=value;
        el(labelRow,'span',label);box.onchange=()=>onChange(box.checked);return box;
    }
    const l=el(p,'label','','checkboxContainer'),c=document.createElement('input',{is:'emby-checkbox'});
    c.type='checkbox';c.setAttribute('is','emby-checkbox');c.checked=value;const caption=el(l,'span',label);l.insertBefore(c,caption);
    c.onchange=()=>onChange(c.checked);return c;
}
function select(p,label,options,value){
    const s=p.closest('.mkv-settings')?settingsField(p,'select',label):field(el(p,'div','','selectContainer'),'select','select',label);
    options.forEach(([key,name])=>s.add(new Option(name,key)));s.value=value;return s;
}
async function withPicker(open){
    const dialogs=[...document.querySelectorAll('dialog.mkv-dialog[open]')];
    for(const d of [...dialogs].reverse()){
        await new Promise(resolve=>{
            d.addEventListener('close',e=>{e.stopImmediatePropagation();resolve();},{capture:true,once:true});
            d.close();
        });
    }
    try{return await open();}
    finally{for(const d of dialogs)if(d.isConnected){d.returnValue='';d.showModal();}}
}
function confirm(title,message,action){return new Promise(resolve=>{const {d,m,f}=modal(title);el(m,'p',message);const cancel=button(f,'Cancel',()=>d.close());button(f,action,()=>d.close('yes'),true);cancel.focus();d.addEventListener('close',()=>resolve(d.returnValue==='yes'),{once:true});});}
const pluginId='7a139018-f83e-4e16-ad71-b689576faa9d';
async function settings(adminPanel=false){
    await loadFields();
    const ctx=await get('Context'),o={...ctx.Options},admin=adminPanel&&ctx.Admin;
    const cfg=admin?await api().getPluginConfiguration(pluginId):null;
    const caps=admin?await get('Capabilities'):{};
    const accounts=admin?await api().getJSON(api().getUrl('Users')):[];
    const {d,m,f}=modal('Settings');d.classList.add('mkv-settings');
    checkbox(m,'Replace source file',o.Replace,v=>{o.Replace=v;output.hidden=v;});
    const output=el(m,'section');output.hidden=o.Replace;
    const mode=select(output,'Output location',[['same','Same folder as the source'],['custom','Custom server folder']],o.Directory?'custom':'same');
    const folder=input(output,'Output folder');folder.placeholder='Absolute folder path on the Emby server';folder.value=o.Directory||ctx.SharedDirectory||'';folder.hidden=!o.Directory;folder.disabled=!ctx.Admin;
    const browse=ctx.Admin?button(output,'Browse…',async()=>{try{const module=await Emby.importModule('./modules/directorybrowser/directorybrowser.js');const Picker=module.default||module;const picker=new Picker();await withPicker(()=>picker.show({path:folder.value,header:'Select output folder',validateWriteable:true,callback:path=>{if(path)folder.value=path;picker.close();}}));browse.focus();}catch(e){notice.textContent=await error(e);}}):null;
    function outputMode(){folder.closest('.inputContainer').hidden=mode.value==='same';folder.hidden=mode.value==='same';if(browse)browse.hidden=folder.hidden;}mode.onchange=outputMode;outputMode();el(output,'small','Existing output files are skipped.');
    checkbox(m,'Rebuild container when tracks already match',o.Rebuild,v=>o.Rebuild=v);
    checkbox(m,'Disable Play while remuxing',o.LockPlay,v=>o.LockPlay=v);
    if(admin){
        el(m,'h3','Allowed users');let selected=new Set(cfg.AllowedUsers||[]);
        const count=el(m,'span');function showCount(){count.textContent=selected.size+' user'+(selected.size===1?'':'s')+' selected';}
        button(m,'Select users…',()=>{const x=modal('Allowed users'),draft=new Set(selected);x.d.classList.add('mkv-settings');accounts.forEach(u=>checkbox(x.m,u.Name,draft.has(String(u.Id)),v=>v?draft.add(String(u.Id)):draft.delete(String(u.Id))));
            button(x.f,'Cancel',()=>x.d.close());button(x.f,'Apply',()=>{selected=draft;cfg.AllowedUsers=[...draft];showCount();x.d.close();},true);});showCount();
        const root=input(m,'Shared output folder for allowed users');root.value=cfg.SharedOutputDirectory||'';root.oninput=()=>cfg.SharedOutputDirectory=root.value.trim();
        el(m,'h3','Resource limits');
        const supported=caps.Cpu||caps.Read||caps.Write;
        if(supported)el(m,'small','Per remux process. CPU is a percentage of total system capacity.');
        else el(m,'p','Remux jobs run without CPU or disk caps. This server does not expose the required cgroup v2 controls to Emby.');
        cfg.Limits={...(cfg.Limits||{})};
        for(const [key,label] of [['Cpu','CPU (%)'],['Read','Disk read (MB/s)'],['Write','Disk write (MB/s)']]){
            if(!caps[key]){if(cfg.Limits[key])el(m,'small',label+' will be reset to Unlimited on Apply.');cfg.Limits[key]=null;continue;}
            const mode=select(m,label,[['off','Unlimited'],['on','Set limit']],cfg.Limits[key]?'on':'off');
            mode.disabled=!caps[key];const n=input(m,label+' limit');n.type='number';n.step='any';n.min='0.001';if(key==='Cpu')n.max='100';
            n.value=cfg.Limits[key]||'';n.closest('.inputContainer').hidden=n.hidden=mode.value==='off';
            mode.onchange=()=>{n.closest('.inputContainer').hidden=n.hidden=mode.value==='off';cfg.Limits[key]=n.hidden?null:Number(n.value);};
            n.oninput=()=>cfg.Limits[key]=Number(n.value);
        }
    }
    const notice=el(m,'p');button(f,'Cancel',()=>d.close());const save=button(f,'Apply',async()=>{save.disabled=true;try{
        if(mode.value==='custom'&&!folder.value.trim())throw Error('Choose an output folder.');
        o.Directory=mode.value==='custom'?folder.value.trim():'';
        if(admin && ['Cpu','Read','Write'].some(k=>cfg.Limits[k]!=null&&(!Number.isFinite(cfg.Limits[k])||cfg.Limits[k]<=0||k==='Cpu'&&cfg.Limits[k]>100)))throw Error('Enter a valid positive resource cap.');
        await post('Preferences',o);if(admin){const latest=await api().getPluginConfiguration(pluginId);latest.AllowedUsers=cfg.AllowedUsers;latest.SharedOutputDirectory=cfg.SharedOutputDirectory;latest.Limits=cfg.Limits;await api().updatePluginConfiguration(pluginId,latest);}
        d.close('applied');
    }catch(e){notice.textContent=await error(e);}finally{save.disabled=false;}},true);
    return new Promise(resolve=>d.addEventListener('close',()=>resolve(d.returnValue==='applied'),{once:true}));
}
const terminal=j=>!['Pending','Running','Paused'].includes(j.Status);
const fraction=j=>Math.floor(j.Files.reduce((a,f)=>a+(f.Status==='Running'?f.Percent:!['Pending','Canceled','Interrupted','Failed'].includes(f.Status)?100:0),0)/Math.max(1,j.Files.length));
async function logs(ticket){
    await loadFields();
    const [diagnostics,jobs]=await Promise.all([get('Logs'),api().getJSON(api().getUrl('MKVRemux/Jobs',{IncludeCleared:true}))]);const entries=[
        ...diagnostics.map(e=>({name:e.Item,state:'Failed',time:e.Time,body:e.Stage+' · '+e.Message})),
        ...jobs.map(j=>({name:j.Name||j.Files[0]?.Name||'Remux',state:j.Status,time:j.Created,ticket:j.Ticket,body:['Preset: '+(j.Preset||''),...j.Files.map(f=>[f.Name,f.Status,f.Stage,f.Destination,f.Ended].filter(Boolean).join(' · ')),...diagnostics.filter(e=>e.Ticket&&e.Ticket===j.Ticket).map(e=>[e.Item,e.Stage,e.Message].join(' · '))].join('\n')}))
    ].sort((a,b)=>Date.parse(b.time)-Date.parse(a.time));
    const {d,m,f}=modal('Logs'),search=input(m,'Search logs');search.type='search';search.placeholder='Search jobs, files, or errors';const filter=select(m,'Result',[['All','All'],['Failed','Failed'],['Skipped','Skipped']],'All');let full=false;checkbox(m,'Include full paths in diagnostic reports',false,v=>{full=v;draw();});const list=el(m,'div');
    function draw(){list.replaceChildren();for(const e of entries){if(filter.value!=='All'&&!(e.state+' '+e.body).toLowerCase().includes(filter.value.toLowerCase()))continue;
        if(!(e.name+' '+e.body).toLowerCase().includes(search.value.toLowerCase()))continue;const det=el(list,'details');det.open=!!ticket&&e.ticket===ticket;const title=new Date(e.time).toLocaleString()+' · '+e.name+' · '+e.state;el(det,'summary',title);
        const safe=e.body.split('\n').map(line=>line.split(' · ').map(part=>/[\\/]/.test(part)?'[path details omitted]':part).join(' · ')).join('\n');
        const report=title+'\n'+(full?e.body:safe);el(det,'pre',report);button(det,'Copy diagnostic report',async()=>{try{await navigator.clipboard.writeText(report);}catch{const t=el(det,'textarea');t.value=report;t.select();}});}
        if(!list.children.length)el(list,'p','No matching entries.');}
    search.oninput=filter.onchange=draw;draw();button(f,'Close',()=>d.close());
}
async function control(j,cmd){if(cmd==='Cancel'&&!await confirm('Cancel remux?','Unfinished temporary output will be discarded.','Cancel job'))return;await post('Control',{Ticket:j.Ticket,Action:cmd});}
function clearable(j){return ['Finished','Failed','Canceled','Interrupted'].includes(j.Status)&&!j.Files.some(f=>f.Status==='Running');}
function phaseText(stage,percent){return ['Remuxing','Verifying'].includes(stage)?stage+' · '+(percent||0)+'%':stage;}
function renderJob(p,j,onRefresh,allowClear=false){const title=el(p,'strong',j.Name||j.Files[0]?.Name||'Job'),status=el(p,'p');status.textContent=j.Status+' · '+fraction(j)+'% · '+j.Files.filter(f=>!['Pending','Running'].includes(f.Status)).length+'/'+j.Files.length+' files';
    const current=j.Files.find(f=>f.Status==='Running');if(current)el(p,'small',current.Name+' · '+phaseText(current.Stage,current.StagePercent));
    const pg=el(p,'progress');pg.max=100;pg.value=fraction(j);const det=el(p,'details');el(det,'summary','Files ('+j.Files.length+')');for(const f of j.Files)el(det,'p',f.Name+' — '+f.Status);
    const cmds=j.Status==='Paused'?['Resume','Cancel']:!terminal(j)?['Pause','Cancel']:['Failed','Interrupted','Canceled'].includes(j.Status)?['Retry']:[];
    for(const cmd of cmds)button(p,cmd,async()=>{try{await control(j,cmd);await onRefresh();}catch(e){status.textContent=await error(e);}});
    button(p,'View log',()=>logs(j.Ticket).catch(async e=>{status.textContent=await error(e);}));
    if(allowClear&&clearable(j))button(p,'Clear',async()=>{
        try{await post('Jobs/Clear',{Ticket:j.Ticket});await onRefresh();}
        catch(e){status.textContent=await error(e);}
    });
}
const css=el(document.head,'style');css.textContent='.mkv-dialog{color:CanvasText;background:Canvas;border:1px solid #8886;border-radius:1em;padding:0;width:min(52em,94vw);max-height:92dvh}.mkv-dialog::backdrop{background:#0009}.mkv-dialog header,.mkv-dialog footer,.mkv-dialog main{padding:.8em 1.2em}.mkv-dialog header,.mkv-dialog footer{display:flex;align-items:center;justify-content:space-between;gap:.7em;border-bottom:1px solid #8885}.mkv-dialog footer{border-top:1px solid #8885;justify-content:flex-end}.mkv-dialog h2{margin:0}.mkv-dialog main{max-height:60dvh;overflow:auto}.mkv-dialog label{display:block;margin:.4em 0}.mkv-dialog input,.mkv-dialog select{font:inherit;max-width:100%;accent-color:#58b74e}.mkv-dialog small,.mkv-dialog p{overflow-wrap:anywhere}.mkv-dialog pre{white-space:pre-wrap;overflow-wrap:anywhere}.mkv-dialog details{border-top:1px solid #8885;padding:.5em 0}.mkv-dialog progress,.mkvJob progress{width:100%;accent-color:#58ba50}.mkv-group{max-height:18dvh;overflow:auto;overscroll-behavior:contain;border-block:1px solid #8885}';
css.textContent+='.mkv-reading{display:flex;align-items:center;gap:.55em}.mkv-spinner{width:1em;height:1em;box-sizing:border-box;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:mkv-spin .8s linear infinite}@keyframes mkv-spin{to{transform:rotate(360deg)}}@media(prefers-reduced-motion:reduce){.mkv-spinner{animation:none}}';
css.textContent+='.mkv-track{display:flex;align-items:center;gap:.8em;width:100%;border:0;border-bottom:1px solid #8883;background:transparent;color:inherit;text-align:start;font:inherit;padding:.62em .2em}.mkv-track:enabled{cursor:pointer}.mkv-track:focus-visible{outline:2px solid currentColor;outline-offset:-2px}.mkv-track span:nth-child(2){overflow-wrap:anywhere;min-width:0}.mkv-track small{margin-inline-start:auto}.mkv-track .keep,.mkv-track .remove{display:grid;place-items:center;flex:none;width:1.55em;height:1.55em;border-radius:.28em;color:white;font-weight:700;background:#398a3a}.mkv-track .remove{background:#bc4545}';
css.textContent+='.mkv-settings[open]{display:flex;flex-direction:column;box-sizing:border-box;overflow:hidden}.mkv-settings header,.mkv-settings footer{flex:none}.mkv-settings main{box-sizing:border-box;min-height:0;max-height:none;overflow-y:auto;overscroll-behavior:contain}.mkv-settings [hidden]{display:none!important}.mkv-settings label,.mkv-settings button,.mkv-settings h2,.mkv-settings h3,.mkv-settings small,.mkv-settings main>p{user-select:none}.mkv-settings input:not([type=checkbox]){user-select:text}.mkv-settings .mkv-field{display:block;position:static;transform:none;width:100%;box-sizing:border-box;min-height:2.8em;padding:.5em .7em;border:1px solid #8887;border-radius:.3em;background:Canvas;color:CanvasText}.mkv-settings .mkv-field:focus-visible{outline:2px solid #59b64f}.mkv-settings .mkv-setting-check{display:flex;align-items:center;gap:.55em;min-height:2.1em;cursor:pointer}.mkv-settings .mkv-setting-check input{position:static;transform:none;appearance:auto;width:1.55em;height:1.55em;margin:0;accent-color:#52ac49}.mkv-settings .inputContainer,.mkv-settings .selectContainer{position:static;margin:.6em 0;transform:none}';
window.MKVRemuxUI={get,post,error,el,button,modal,checkbox,confirm,settings,logs,clearable,renderJob,fraction,terminal,phaseText};
})();
