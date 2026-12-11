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
/* MKVRemux detail actions for the server-hosted Emby Web client. */
(function(){
'use strict';
if(window.__mkvRemuxDetail)return;window.__mkvRemuxDetail=true;
const {get,post,error,el,button,modal,checkbox,confirm,settings,renderJob,fraction,terminal,phaseText}=window.MKVRemuxUI;
let hintNumber=0;
function availability(b,reason){
    if(!b.dataset.hintBound){
        b.dataset.hintBound='1';
        let tip;
        const hide=()=>{tip?.remove();tip=null;b.removeAttribute('aria-describedby');};
        const show=()=>{
            hide();if(!b.dataset.reason)return;
            tip=el(b.closest('dialog')||document.body,'div',b.dataset.reason);
            tip.id='mkv-hint-'+(++hintNumber);tip.setAttribute('role','tooltip');
            b.setAttribute('aria-describedby',tip.id);
            Object.assign(tip.style,{position:'fixed',zIndex:'99999',maxWidth:'min(30em,90vw)',padding:'.5em .8em',borderRadius:'.4em',background:'#272727',color:'white',pointerEvents:'none'});
            const r=b.getBoundingClientRect();tip.style.left=Math.max(4,Math.min(r.left,innerWidth-tip.offsetWidth-5))+'px';tip.style.top=(r.bottom+tip.offsetHeight+6<innerHeight?r.bottom+3:Math.max(3,r.top-tip.offsetHeight-3))+'px';
        };
        b.addEventListener('focus',show);b.addEventListener('mouseenter',show);
        b.addEventListener('blur',hide);b.addEventListener('mouseleave',hide);
        b.addEventListener('click',e=>{if(b.dataset.reason){e.stopImmediatePropagation();e.preventDefault();show();}},true);
        b.refreshHint=()=>{if(tip)show();};
    }
    if(b.dataset.reason!==(reason||'')){b.dataset.reason=reason||'';b.refreshHint();}
    b.disabled=false;b.setAttribute('aria-disabled',String(!!reason));b.title=reason||'';
    b.style.opacity=reason?'.55':'';b.style.cursor=reason?'help':'';
}
function canonical(code){try{return Intl.getCanonicalLocales(code.trim())[0].toLowerCase();}catch{return code.trim().toLowerCase();}}
function matches(rule,lang){if(rule==='*')return true;const tag=canonical(lang||'und');return (rule||'').split(',').some(s=>{const code=canonical(s);return tag===code||tag.startsWith(code+'-');});}
function presetTracks(tracks,preset){
    const counts={audio:0,subtitles:0};
    for(const track of tracks)if(['audio','subtitles'].includes(track.Type))counts[track.Type]++;
    return new Set(tracks.filter(track=>{
        const type=track.Type;
        if(type!=='audio'&&type!=='subtitles')return true;
        if(type==='subtitles'&&preset.subtitles==='none')return false;
        if(preset.keepOnlyTrack!==false&&counts[type]===1)return true;
        if(type==='audio'&&preset.keepUndAudio!==false&&matches('und',track.Language))return true;
        return matches(preset[type],track.Language)||(type==='subtitles'&&preset.forced&&track.Forced);
    }).map(track=>track.Id));
}
function ticket(){const bytes=crypto.getRandomValues(new Uint8Array(16));bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('').replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/,'$1-$2-$3-$4-$5');}
function displayName(i){return i.Type==='Episode'?i.SeriesName+' · S'+i.ParentIndexNumber+'E'+i.IndexNumber+' · '+i.Name:i.Type==='Season'?(i.SeriesName||'')+' · '+i.Name:i.Name;}
function middleName(name,width,measure){
    if(measure(name)<=width)return name;
    const chars=Array.from(name);
    let lo=0,hi=chars.length-1,best=width>=measure('…')?'…':'';
    while(lo<=hi){
        const count=Math.floor((lo+hi)/2),end=Math.floor(count/2);
        const text=chars.slice(0,Math.ceil(count/2)).join('')+'…'+(end?chars.slice(-end).join(''):'');
        if(measure(text)<=width){best=text;lo=count+1;}else hi=count-1;
    }
    return best;
}
let measuring;
function labelVersions(view){
    const select=view.querySelector('.selectSource');
    if(!select?.offsetWidth)return;
    const sources=view.controller?._currentPlaybackMediaSources||view.controller?.currentItem?.MediaSources||[];
    const options=Array.from(select.options);
    const names=options.map(o=>sources.find(s=>String(s.Id)===o.value)?.Path?.split(/[\\/]/).pop());
    if(!names.some(Boolean))return;
    const wrapper=select.closest('.emby-select-wrapper');
    if(wrapper){wrapper.style.minInlineSize='0';wrapper.style.maxInlineSize='100%';}
    const caption=select.closest('label');
    if(caption){caption.style.maxInlineSize='100%';caption.style.minInlineSize='0';}
    const css=getComputedStyle(select);
    measuring||=document.createElement('canvas').getContext('2d');
    measuring.font=css.font||css.fontSize+' '+css.fontFamily;
    const measure=text=>measuring.measureText(text).width;
    const padding=parseFloat(css.paddingLeft)+parseFloat(css.paddingRight);
    const outer=padding+parseFloat(css.borderLeftWidth)+parseFloat(css.borderRightWidth)+2;
    const width=Math.ceil(Math.max(...options.map((o,i)=>measure(names[i]||o.text)))+outer);
    select.style.inlineSize=width+'px';
    select.style.maxInlineSize='100%';
    const available=Math.max(0,select.clientWidth-padding-1);
    options.forEach((option,i)=>{
        const full=names[i];if(!full)return;
        const text=middleName(full,available,measure);
        if(option.text!==text)option.text=text;
        option.title=text===full?'':full;
    });
    select.title=select.selectedOptions[0]?.title||'';
    if(wrapper)wrapper.title=select.title;
    if(!select.dataset.mkvFilename){
        select.dataset.mkvFilename='1';
        const tooltip=()=>{select.title=select.selectedOptions[0]?.title||'';if(wrapper)wrapper.title=select.title;};
        select.addEventListener('change',tooltip);select.addEventListener('mouseenter',tooltip);
        if(window.ResizeObserver){
            const observer=new ResizeObserver(()=>{if(select.isConnected)labelVersions(view);else observer.disconnect();});
            observer.observe(select);
        }
    }
}
function chooseVersion(ids,preferred,original){
    return [preferred,original,...ids].map(String).find(id=>ids.includes(id))||'';
}
function selectVersion(select,id){
    if(!select||!id||select.value===id||!Array.from(select.options).some(o=>o.value===id))return;
    select.value=id;select.dispatchEvent(new Event('change',{bubbles:true}));
}
let deletionRefresh=false;
async function afterCopyDeleted(view,item,result,preferred,path,active){
    const original=result.OriginalItemId;
    const selector=()=>view?.querySelector('.selectSource');
    const before=view?.controller?._currentPlaybackMediaSources||[];
    const surviving=before.filter(s=>s.Path!==path).map(s=>String(s.Id));
    const preserved=before.some(s=>String(s.Id)===String(preferred)&&s.Path===path)?null:preferred;
    const wanted=chooseVersion(surviving,preserved,original);
    if(active()&&item.Type!=='Season')selectVersion(selector(),wanted);
    const until=Date.now()+60000;
    let lastError;
    while(active()&&Date.now()<until){
        try{
            const info=await get('IndexedVersion/'+original+'/'+result.Notice);
            if(!active())return;
            if(info.Removed&&!info.SourceId){
                if(item.Type==='Season')return;
                const ids=(info.Remaining||[]).map(String);
                const next=chooseVersion(ids,preserved,info.OriginalId);
                if(!next)throw Error('Waiting for a remaining version.');
                if(String(item.Id)!==original && view?.controller?.currentItem?.Path===path){
                    const [route,query]=location.hash.split('?');const params=new URLSearchParams(query);
                    params.set('id',original);location.replace(route+'?'+params);return;
                }
                await view.controller.refreshData();
                if(!active())return;
                const select=selector(),shown=Array.from(select?.options||[],o=>o.value);
                if(shown.length===ids.length&&ids.every(id=>shown.includes(id))){
                    selectVersion(select,next);labelVersions(view);return next;
                }
            }
        }catch(e){lastError=await error(e);}
        await new Promise(resolve=>setTimeout(resolve,1000));
    }
    if(active())throw Error(lastError||'Emby is still updating the version list.');
}
function sourceLabel(file){
    if(!Number.isFinite(file.SizeBytes)||file.SizeBytes<0)return file.Name;
    const units=['B','KiB','MiB','GiB','TiB','PiB','EiB'];
    let size=file.SizeBytes,unit=0;
    while(size>=1024&&unit<units.length-1){size/=1024;unit++;}
    return file.Name+' · '+Number(size.toFixed(1))+' '+units[unit];
}
async function preview(item,view,sourceId){
    if(document.querySelector('dialog[open][data-mkv-preview]'))return;
    const {d,h,m,f}=modal('Remux · '+displayName(item));d.dataset.mkvPreview='1';
    const loading=el(m,'p','','mkv-reading');loading.setAttribute('role','status');
    el(loading,'span','','mkv-spinner').setAttribute('aria-hidden','true');
    const label=el(loading,'span','Reading tracks…');
    const note=el(m,'p'),list=el(m,'div'),rows=[];let ctx,files=[],loaded=false,busy=false;
    const season=item.Type==='Season',id=ticket();button(f,'Close',()=>d.close());
    const why=r=>r.plan.OutputExists?'Output exists':r.plan.Tracks.some(t=>t.Type==='audio')&&!r.plan.Tracks.some(t=>t.Type==='audio'&&r.keep.has(t.Id))?'Choose audio':
        r.keep.size===r.plan.Tracks.length?(r.plan.Verified?'Previously remuxed':ctx.Options.Rebuild?'':'Tracks already match'):'';
    function update(){
        const n=rows.filter(r=>!why(r)).length;
        note.textContent=(ctx.Active||'Keep all')+' · '+n+' to remux · '+(rows.length-n)+' skipped';
        for(const r of rows){const reason=why(r);r.summary.textContent=r.name+' — '+(reason==='Choose audio'?reason:reason?'Skip · '+reason:r.keep.size===r.plan.Tracks.length?'Rebuild container':'Keep '+r.keep.size+' of '+r.plan.Tracks.length+' tracks');r.path.textContent='Destination · '+r.plan.Destination;}
        const reasons=[...new Set(rows.map(why))].map(x=>x==='Tracks already match'?'Tracks already match. Enable “Rebuild container when tracks already match” to remux anyway.':x);
        availability(go,busy?'Waiting for confirmation or submitting the job.':!loaded?'Reading tracks…':rows.some(r=>why(r)==='Choose audio')?'Select an audio track to continue.':!n?(rows.length?reasons.join(' · '):'No local MKV files found.'):'');
    }
    const go=button(f,season?'Remux season':'Remux',async()=>{if(busy)return;busy=true;update();const selected=rows.filter(r=>!why(r));try{
        const count=selected.length,action=ctx.Options.Replace?'Replace '+count+' source file'+(count===1?'':'s'):'Create '+count+(count===1?' copy':' copies');
        if(!await confirm('Confirm remux',action+' · '+(rows.length-count)+' skipped. '+(ctx.Options.Replace?'Each original will be replaced after verification.':''),action))return;
        await post('Jobs',{Scope:season?item.Id:rows[0].id,Ticket:id,Options:ctx.Options,Files:rows.map(r=>({Id:r.id,Token:r.plan.Token,Keep:[...r.keep]}))});
        d.close();lastPoll=0;sync();
    }catch(e){note.textContent=await error(e);}finally{busy=false;if(d.open){const msg=note.textContent;update();note.textContent=msg;}}},true);availability(go,'Reading tracks…');
    const cfg=button(h,'Settings',async()=>{try{if(!await settings())return;loaded=false;availability(go,'Refreshing the preview…');ctx=await get('Context');
        for(const r of rows){const p=await get('Plan/'+r.id);if(p.Token!==r.plan.Token)throw Error('Source changed. Close and reopen the preview.');r.plan=p;}
        loaded=true;update();}catch(e){note.textContent=await error(e);availability(go,note.textContent);}});cfg.disabled=true;
    try{
        ctx=await get('Context');files=await get('List/'+item.Id+(sourceId?'?SourceId='+encodeURIComponent(sourceId):''));
        const preset=JSON.parse(ctx.Presets||'[]').find(p=>p.name===ctx.Active)||{audio:'*',subtitles:'*'};
        const entries=files.map(file=>{
            const container=el(list,season?'details':'section');
            const name=sourceLabel(file);
            return {file,name,container,summary:el(container,season?'summary':'h3',name),path:el(container,'small')};
        });
        for(const {file,name,container,summary,path} of entries){if(!d.open)return;
            if(season)label.textContent='Reading tracks… '+(rows.length+1)+' of '+files.length;
            const plan=await get('Plan/'+file.Id);if(!d.open)return;
            const keep=presetTracks(plan.Tracks,preset);
            const r={id:file.Id,name,plan,keep,summary,path};rows.push(r);
            if(ctx.Admin)for(const target of plan.DeleteTargets||[]){
                const action=target.Replace?'Delete remuxed source':'Delete copy';
                const del=button(container,action+'…',async()=>{
                    if(busy||!loaded)return;
                    busy=true;
                    const warning=target.Replace?'This removes the playable library file. The pre-remux original cannot be restored by MKVRemux.':'This deletes the remuxed copy only.';
                    let deleted=false;
                    const controls=Array.from(d.querySelectorAll('button'),b=>[b,b.disabled]);
                    const hash=location.hash,active=()=>d.open&&location.hash===hash;
                    const previous=view?.querySelector('.selectSource')?.value;
                    try{
                        if(!await confirm(action+'?',target.Path+' — '+warning,action))return;
                        controls.forEach(([b])=>b.disabled=true);
                        d.setAttribute('aria-busy','true');del.textContent='Deleting…';
                        const spinner=el(del,'span','','mkv-spinner');spinner.style.display='inline-block';spinner.style.marginInlineStart='.5em';spinner.setAttribute('aria-hidden','true');
                        deletionRefresh=true;stopVersionWatch();
                        const result=await post('DeleteVerified',{Id:r.id,Ticket:target.Ticket,Token:target.Token});
                        deleted=true;lastPoll=0;lastContext=0;
                        if(target.Replace){d.close();return;}
                        note.textContent='Copy deleted. Refreshing file versions…';
                        const refresh=async()=>{
                            const next=await afterCopyDeleted(view,item,result,previous,target.Path,active);
                            if(!active()){if(d.open)d.close();return;}
                            d.close();await preview(item,view,next);
                        };
                        try{await refresh();}catch(e){
                            list.replaceChildren();go.remove();cfg.remove();del.remove();
                            note.textContent='Copy deleted. '+await error(e);
                            button(f,'Refresh versions',async function(){
                                this.disabled=true;
                                try{await refresh();}catch(failure){note.textContent='Copy deleted. '+await error(failure);}
                                finally{this.disabled=false;}
                            });
                        }
                    }catch(e){note.textContent=await error(e);}
                    finally{
                        deletionRefresh=false;busy=false;d.removeAttribute('aria-busy');
                        controls.forEach(([b,disabled])=>b.disabled=disabled);
                        if(!deleted)del.textContent=action+'…';
                    }
                });
                if(target.Pending){
                    del.disabled=true;del.title='Available after the background checksum finishes.';
                    const check=async()=>{
                        if(!d.open||!del.isConnected)return;
                        try{
                            const targets=await get('DeleteTargets/'+r.id);
                            const match=targets.find(t=>t.Path===target.Path&&t.Ticket===target.Ticket);
                            if(!match){del.remove();return;}
                            if(!match.Pending&&match.Token&&!busy){
                                Object.assign(target,match);del.disabled=false;del.title='';return;
                            }
                        }catch{/* Retry while this preview is open. */}
                        if(d.open)setTimeout(check,3000);
                    };
                    setTimeout(check,3000);
                }
            }
            let trackList;
            function tracks(){
                if(trackList)return;
                trackList=el(container,'div','','mkv-tracks');
                function draw(focusId){
                    trackList.replaceChildren();
                    for(const kept of [true,false]){
                        const subset=r.plan.Tracks.filter(t=>keep.has(t.Id)===kept);
                        el(trackList,'h3',(kept?'Tracks to keep':'Tracks to remove')+' ('+subset.length+')');
                        if(!kept&&!subset.length)el(trackList,'p','No tracks to remove.');
                        for(const t of subset){
                            const mutable=['audio','subtitles'].includes(t.Type);
                            const row=el(trackList,'button','','mkv-track');row.type='button';row.disabled=!mutable;
                            row.dataset.trackId=t.Id;row.setAttribute('role','checkbox');row.setAttribute('aria-checked',String(kept));
                            const mark=el(row,'span',kept?'✓':'−',kept?'keep':'remove');mark.setAttribute('aria-hidden','true');
                            el(row,'span',[t.Language,t.Name,t.Codec,t.Detail,t.Forced?'forced':''].filter(Boolean).join(' · '));
                            el(row,'small',t.Type+(mutable?'':' · locked'));
                            row.onclick=()=>{if(kept)keep.delete(t.Id);else keep.add(t.Id);draw(t.Id);update();};
                        }
                    }
                    if(focusId!=null)trackList.querySelector('[data-track-id="'+focusId+'"]')?.focus();
                }
                draw();
            }
            if(season)container.ontoggle=()=>{if(container.open)tracks();};
            if(!season||container.open)tracks();
            update();
        }
        loaded=true;update();if(!rows.length)note.textContent='No local MKV files found.';cfg.disabled=false;
    }catch(e){note.textContent='Preview failed · '+await error(e);availability(go,note.textContent);}finally{loading.remove();}
}
async function progress(j){const {d,m,f}=modal('Remux progress');button(f,'Close',()=>d.close());
    async function paint(){clearTimeout(timer);if(!d.open)return;try{const current=(await get('Jobs')).find(x=>String(x.Ticket).replace(/-/g,'')===String(j.Ticket).replace(/-/g,''));if(!d.open||!current)return;const open=m.querySelector('details')?.open;m.replaceChildren();renderJob(m,current,paint);m.querySelector('details').open=!!open;if(!terminal(current))timer=setTimeout(paint,1300);}catch(e){m.textContent=await error(e);}}
    let timer;d.onclose=()=>{clearTimeout(timer);d.remove();};await paint();}
// A copy can finish between two progress polls. Its server ticket is independent of job activity.
let versionWatch=null;
function stopVersionWatch(){
    if(!versionWatch)return;
    clearTimeout(versionWatch.timer);
    versionWatch=null;
}
function watchVersion(view,button,itemId,ticket){
    const identity=[ApiClient.serverId(),ApiClient.getCurrentUserId(),itemId,ticket].join(':');
    if(!ticket){stopVersionWatch();return;}
    if(versionWatch?.identity===identity && versionWatch.view===view && versionWatch.button===button)return;
    stopVersionWatch();
    const state={identity,view,button,timer:null,started:Date.now()};
    versionWatch=state;
    const visible=()=>versionWatch===state && view.isConnected && button.offsetWidth &&
        String(view.controller?.currentItem?.Id)===String(itemId) &&
        new URLSearchParams(location.hash.split('?')[1]).get('id')===String(itemId);
    let awaitScan=false,refreshedAfterScan=false;
    async function poll(){
        if(!visible()){if(versionWatch===state)stopVersionWatch();return;}
        try{
            const result=await get('IndexedVersion/'+itemId+'/'+ticket+(awaitScan?'?Wait=true':''));
            awaitScan=!!result.Scanning;
            if(!visible())return;
            if(!result.Removed&&!result.Scanning&&!result.SourceId&&!refreshedAfterScan){
                await view.controller.refreshData();
                refreshedAfterScan=true;
                if(!visible())return;
            }
            if(result.Removed?!result.SourceId:result.SourceId){
                const selector=()=>view.querySelector('.selectSource');
                const ready=()=>{
                    const select=selector();if(!select)return false;
                    const ids=Array.from(select.options,o=>o.value);
                    if(!result.Removed)return !!select.offsetWidth && ids.includes(String(result.SourceId));
                    const remaining=result.Remaining.map(String);
                    return ids.length===remaining.length && remaining.every(id=>ids.includes(id)) &&
                        (!!select.offsetWidth)===(remaining.length>1);
                };
                if(!ready()){
                    const previous=selector()?.value;
                    await view.controller.refreshData();
                    if(!visible())return;
                    if(result.Removed && ready()){
                        const select=selector(),ids=Array.from(select.options,o=>o.value);
                        const next=chooseVersion(ids,previous,result.OriginalId);
                        if(ids.includes(next)&&select.value!==next){
                            select.value=next;select.dispatchEvent(new Event('change',{bubbles:true}));
                        }
                    }
                }
                if(ready())return;
            }
        }catch(e){awaitScan=false;if(!visible())return;}
        if(Date.now()-state.started>=900000)return;
        state.timer=setTimeout(poll,awaitScan?0:Date.now()-state.started<30000?2500:6000);
    }
    poll();
}
let fallbackSeason='',key='',current,ctx,activity={},lastScope='',lastPoll=0,lastContext=0,working=false;
const locked=new Map();
function restore(){for(const [b,p] of locked){b.disabled=p.disabled;b.title=p.title;}locked.clear();}
async function sync(){
    if(working||!window.ApiClient?.getCurrentUserId)return;
    const user=ApiClient.getCurrentUserId(),id=new URLSearchParams(location.hash.split('?')[1]).get('id'),anchor=[...document.querySelectorAll('.btnMoreCommands')].find(x=>x.offsetWidth);
    if(!anchor||!id||!user){stopVersionWatch();restore();key='';return;}
    working=true;
    try{const next=[ApiClient.serverId(),user,id].join(':');
        if(next!==key||Date.now()-lastContext>15000){restore();fallbackSeason='';[current,ctx]=await Promise.all([ApiClient.getItem(user,id),get('Context')]);lastContext=Date.now();lastPoll=0;key=next;}
        if(!['Movie','Episode','Series','Season'].includes(current.Type)){restore();return;}
        const view=anchor.closest('.page')||document;const sel=current.Type==='Series'?view.querySelector('.detailSelectSeason'):null;
        let scope=current.Type==='Series'?(sel?.singleValue||sel?.value||fallbackSeason):id;
        let unavailable='';
        if(!scope){
            const seasons=await ApiClient.getJSON(ApiClient.getUrl('Shows/'+id+'/Seasons',{UserId:user}));
            if(seasons.Items?.length===1)scope=fallbackSeason=seasons.Items[0].Id;
            else unavailable=seasons.Items?.length?'Select a season to preview its episodes.':'No season is available for this show.';
        }
        if(!anchor.offsetWidth)return;
        if(!scope)activity={};else if(lastScope!==String(scope)||Date.now()-lastPoll>1400){activity=await get('Status/'+scope);lastPoll=Date.now();lastScope=String(scope);}
        if(!anchor.offsetWidth||String(current.Id)!==id)return;
        const job=activity.Active?activity:null,lock=activity.LockPlay;
        if(lock){for(const b of anchor.parentElement.querySelectorAll('.btnMainPlay,.btnResume'))if(!locked.has(b)){locked.set(b,{disabled:b.disabled,title:b.title});b.disabled=true;b.title='Remux in progress';}}else restore();
        if(!ctx.Enabled){stopVersionWatch();view.querySelector('.mkvremuxAction')?.remove();return;}
        let b=view.querySelector('.mkvremuxAction');if(!b){b=document.createElement('button');b.type='button';b.className='mkvremuxAction raised detailButton emby-button';
            anchor.after(b);}
        if(current.Type==='Movie'||current.Type==='Episode')labelVersions(view);
        if(!deletionRefresh)watchVersion(view,b,id,['Episode','Movie'].includes(current.Type)?activity.CopyTicket:null);
        const pct=job?.Percent||0;
        b.textContent=job?(job.Status==='Paused'?'Paused':job.Stage?phaseText(job.Stage,job.StagePercent):job.Status):['Season','Series'].includes(current.Type)?'Remux season':'Remux';
        availability(b,unavailable||(job&&!job.Ticket?'Another user is remuxing this item.':''));b.style.background=job?'linear-gradient(to right,#438a40 '+pct+'%,#555 0)':'';
        b.onclick=async()=>{try{if(job){await progress(job);return;}const target=current.Type==='Series'?await ApiClient.getItem(user,scope):current;await preview(target,view,['Episode','Movie'].includes(target.Type)?view.querySelector('.selectSource')?.value:null);}catch(e){alert(await error(e));}};
    }catch{restore();}finally{working=false;}
}
window.addEventListener('hashchange',()=>{stopVersionWatch();restore();setTimeout(sync,150);});setInterval(sync,1250);
})();
