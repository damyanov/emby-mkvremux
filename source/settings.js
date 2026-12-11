define([],function(){
'use strict';
const id='7a139018-f83e-4e16-ad71-b689576faa9d';
const types=['audio','subtitles'];
const POPULAR='en cmn hi es arb fr bn pt ru id ur de ja pcm arz mr vi te ha tr pnb sw tl ta yue wuu pes ko th jv it gu apc am kn bho apd yo cjy nan pl my arq hak ln ary ory uk hsn ml sd pa su ig prs npi zsm uzn zu aec pbu gaz skr nl so ro as gan pbt ceb kk mag ars si acm xh km af fuv mai wo kmr hne rw tts ny bm sn azb tn nso bar ht ug st el sv ctg rn dyu dcc vjk lg ayn aeb cs ktu acw acq hu sck hae wes ayp mos mnp syl ibb swc rkt cdo ti tg he gax azj afb ts ak bgc knc ca ilo shu ki sr suk kng bg sat kab rwr nod umb tk mad kri plt sk fub'.split(' ');
const labels={video:'Video',audio:'Audio',subtitles:'Subtitles'};
const defaults={keepUndAudio:true,keepOnlyTrack:true};
const neutral={...defaults,name:'Keep all',video:'*',audio:'*',subtitles:'*',forced:false};
const tag=/^[a-z]{2,3}(-[a-z0-9]+)*$/i;
function validate(p){
    if(!p||typeof p.name!=='string'||!p.name.trim())throw Error('Enter a preset name.');
    for(const k of types){
        const rule=p[k];
        if(typeof rule!=='string'||!(rule==='*'||(k==='subtitles'&&rule==='none')||rule.split(',').every(t=>tag.test(t.trim()))))
            throw Error('Choose a valid '+k+' language rule.');
    }
    for(const key of Object.keys(defaults))if(key in p&&typeof p[key]!=='boolean')throw Error('Invalid preset setting: '+key);
    if(typeof p.forced!=='boolean')throw Error('Invalid forced subtitle setting.');
}
function download(p){
    validate(p);
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([JSON.stringify({...defaults,...p},null,2)],{type:'application/json'}));
    a.download=p.name+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
function stored(cfg){const all=JSON.parse(cfg.Presets||'[]').filter(p=>p.name!=='Keep all');return [neutral,...all.map(p=>({...defaults,...p}))];}
async function errorText(error){
    let message=error.message||error.statusText||String(error);
    if(typeof error.text==='function'){
        const body=await error.text().catch(()=>'');
        try{const parsed=JSON.parse(body);message=parsed.Message||parsed.ResponseStatus?.Message||message;}
        catch{if(body)message=body.slice(0,320);}
    }
    return message;
}
return function(view){
 const $=s=>view.querySelector('.'+s);
 const get=path=>ApiClient.getJSON(ApiClient.getUrl('MKVRemux/'+path));
 let presets=[],languages,opening=false;
 async function load(){
    const context=await get('Context');
    $('runningVersion').textContent=context.PluginVersion;
    $('updates').hidden=!context.Admin;
    const cfg=await ApiClient.getPluginConfiguration(id);
    presets=stored(cfg);
    $('presets').replaceChildren(...presets.map(p=>new Option(p.name,p.name)));
    $('presets').value=cfg.Active;$('binary').value=cfg.Executable||'';
    $('deletePreset').disabled=$('presets').value==='Keep all';
    $('activeInfo').textContent='Active preset: '+cfg.Active;
 }
 function selected(){const p=presets.find(p=>p.name===$('presets').value);if(!p)throw Error('Select a preset.');return p;}
 function bind(key,event,fn){$(key).addEventListener(event,async()=>{try{await fn();}catch(e){$('notice').textContent=await errorText(e);}});}
 async function updateRequest(route,body){
    const headers={'Accept':'application/json','X-Emby-Token':ApiClient.accessToken()};
    const options={method:body?'POST':'GET',headers,cache:'no-store',redirect:'error'};
    if(body){headers['Content-Type']='application/json';options.body=JSON.stringify(body);}
    const response=await fetch(ApiClient.getUrl('MKVRemux/'+route),options);
    const text=await response.text();
    const status='HTTP '+response.status;
    if(!text.trim())throw Error(status+' · Emby returned an empty response.');
    let data;
    try{data=JSON.parse(text);}catch{throw Error(status+' · Emby returned an unreadable response.');}
    if(!response.ok)throw Error(status+' · '+(data?.ResponseStatus?.Message||data?.Message||response.statusText));
    if(!data||(body?!data.Message:!data.Latest))throw Error(status+' · Incomplete update response.');
    return data;
 }
 let release,dashboard;
 function installable(info){
    if(info?.CanInstall!==true||info.RestartRequired||info.NeedsInstaller)return false;
    const versions=[info.Latest,info.Installed||$('runningVersion').textContent];
    if(!versions.every(v=>/^\d+\.\d+\.\d+(?:\.\d+)?$/.test(v)))return false;
    const [latest,current]=versions.map(v=>v.split('.').map(Number));
    for(let i=0;i<4;i++){const diff=(latest[i]||0)-(current[i]||0);if(diff)return diff>0;}
    return false;
 }
 async function checkDashboard(){
    dashboard=null;$('rebuildSlot').hidden=true;$('dashboardCommand').textContent='';
    $('dashboardStatus').textContent='Checking dashboard integration…';
    try{
        dashboard=await get('DashboardIntegration');
        $('dashboardStatus').textContent=dashboard.Message;
        $('rebuildSlot').hidden=!dashboard.CanRebuild;
        if(!dashboard.CanRebuild)$('dashboardCommand').textContent=dashboard.Command||'';
    }catch(e){$('dashboardStatus').textContent='Dashboard check failed. '+await errorText(e);}
 }
 bind('rebuild','click',async()=>{
    if(!dashboard?.CanRebuild||$('checkUpdate').disabled)return;
    $('checkUpdate').disabled=$('installUpdate').disabled=$('rebuild').disabled=true;
    try{
        if(!await ui.confirm('Rebuild dashboard integration?', 'Back up the current dashboard index and repair '+dashboard.Files.join(', ')+'?', 'Rebuild'))return;
        const result=await updateRequest('DashboardIntegration/Rebuild',{Fingerprint:dashboard.Fingerprint});
        $('dashboardStatus').textContent=result.Message;
        $('rebuildSlot').hidden=true;dashboard=null;
    }catch(e){$('dashboardStatus').textContent='Rebuild failed. '+await errorText(e);$('dashboardCommand').textContent=dashboard?.Command||'';}
    finally{$('checkUpdate').disabled=$('installUpdate').disabled=$('rebuild').disabled=false;}
 });
 function renderUpdate(info){
    release=info;
    $('latestVersion').textContent=' · Latest available version: '+info.Latest;
    $('latestVersion').hidden=false;
    $('updateStatus').textContent='Latest installer: '+info.Installer+'. '+info.Message;
    $('updateNotes').textContent=info.Notes;
    $('installSlot').hidden=$('installUpdate').hidden=!installable(info);
    $('updateFiles').replaceChildren();
    if(installable(info))for(const path of info.Files)ui.el($('updateFiles'),'li',path);
    $('updateScript').hidden=info.Integration!=='violentmonkey';
    $('updateCommand').textContent=info.Command;
    $('updateRecovery').hidden=!info.NeedsInstaller;
 }
 bind('checkUpdate','click',async()=>{
    release=null;$('checkUpdate').disabled=true;$('installSlot').hidden=$('installUpdate').hidden=true;$('updateRecovery').hidden=true;
    $('updateFiles').replaceChildren();$('updateNotes').textContent='';$('updateStatus').textContent='Checking the stable version on GitHub…';
    $('latestVersion').hidden=true;
    const local=checkDashboard();
    try{renderUpdate(await updateRequest('Updates'));}
    catch(e){release=null;$('updateStatus').textContent='Update check failed. '+await errorText(e);}
    finally{await local;$('checkUpdate').disabled=false;}
 });
 bind('installUpdate','click',async()=>{
    const info=release;if(!installable(info)||$('checkUpdate').disabled)return;
    $('installUpdate').disabled=$('checkUpdate').disabled=true;
    try{
        const message='Install MKVRemux '+info.Latest+'? Files: '+info.Files.join(', ')+'. Restart Emby afterward to activate the update.';
        if(!await ui.confirm('Install plugin update?',message,'Install update'))return;
        $('updateStatus').textContent='Downloading and verifying the release…';
        const result=await updateRequest('Updates/Install',{Release:info.Release,Checksum:info.Checksum});
        $('updateStatus').textContent=result.Message;$('installSlot').hidden=$('installUpdate').hidden=true;$('updateFiles').replaceChildren();release=null;
    }catch(e){$('updateStatus').textContent='Update failed. '+await errorText(e);$('updateRecovery').hidden=false;}
    finally{$('installUpdate').disabled=$('checkUpdate').disabled=false;}
 });
 bind('test','click',async()=>{
    $('test').disabled=true;$('testStatus').textContent='Testing…';
    try{const cfg=await ApiClient.getPluginConfiguration(id);cfg.Executable=$('binary').value.trim();
        await ApiClient.updatePluginConfiguration(id,cfg);languages=null;
        const result=await get('Test');if(!result?.Message)throw Error('Missing version in server response.');
        $('testStatus').textContent=result.Message;
    }catch(e){$('testStatus').textContent='Test failed: '+await errorText(e);}
    finally{$('test').disabled=false;}
 });
 async function editor(initial,title){
    if(opening||document.getElementById('mkvPresetEditor'))return;
    opening=true;
    let helper,catalog;
    try{
        $('notice').textContent='Loading languages…';
        const module=await Emby.importModule('./modules/dialoghelper/dialoghelper.js');
        helper=module.default||module;
        if(!languages)languages=await get('Languages');
        catalog=languages;
    }finally{opening=false;}
    $('notice').textContent='';
    const d=helper.createDialog({modal:false,enableHistory:false,removeOnClose:true,swipeClose:false});
    d.id='mkvPresetEditor';d.setAttribute('aria-label',title);
    d.style.cssText='display:flex;flex-direction:column;width:min(68em,96vw);max-height:94dvh;box-sizing:border-box;overflow:hidden';
    d.innerHTML='<header style="display:flex;align-items:center;gap:.6em;padding:.6em 1.1em"><button is="emby-button" type="button" class="cancel paper-icon-button-light" aria-label="Close"><i class="md-icon">close</i></button><h2 class="sectionTitle"></h2></header>'+
    '<div style="flex:1;min-height:0;overflow:auto;padding:0 1.8em">'+
    '<div class="inputContainer"><input is="emby-input" class="name" label="Preset name"></div>'+
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(15em,100%),1fr));gap:.8em"><div class="selectContainer"><select is="emby-select" class="type" label="Track type"></select></div>'+
    '<div class="selectContainer"><select is="emby-select" class="mode" label="Language selection"></select></div></div>'+
    '<section class="picker"><label style="display:flex;justify-content:space-between;align-items:center">Show all languages<input class="allLang" type="checkbox" role="switch"></label><div class="inputContainer"><input is="emby-input" class="search" type="search" label="Search languages" placeholder="Language name or code"></div>'+
    '<p class="langCount fieldDescription" aria-live="polite"></p><div class="results" tabindex="0" role="region" aria-label="Languages" style="height:clamp(7em,35dvh,26em);margin:.7em 0;border-block:1px solid #8886;overflow-y:scroll;overflow-x:hidden;scrollbar-gutter:stable;overscroll-behavior:contain"></div></section>'+
    '<label class="checkboxContainer"><input is="emby-checkbox" class="undAudio" type="checkbox"><span>Keep audio tracks with undetermined language (und)</span></label>'+
    '<label class="checkboxContainer"><input is="emby-checkbox" class="onlyTrack" type="checkbox"><span>Keep the only track of each type</span></label>'+
    '<label class="checkboxContainer"><input is="emby-checkbox" class="forced" type="checkbox"><span>Always keep forced subtitles</span></label>'+
    '<h3>Tracks to keep</h3><div class="summary"></div><p class="feedback" aria-live="polite"></p>'+
    '</div><footer style="padding:.8em 1.8em"><button is="emby-button" class="save raised button-submit" style="display:flex;align-items:center;justify-content:center;text-align:center;width:100%;margin-inline:0;box-sizing:border-box">Save and activate</button></footer>';
    const exportButton=document.createElement('button',{is:'emby-button'});
    exportButton.className='export raised emby-button';exportButton.textContent='Export preset';
    d.querySelector('.feedback').before(exportButton);
    const el=s=>d.querySelector('.'+s);
    d.querySelector('h2').textContent=title;
    el('name').value=initial.name;el('forced').checked=initial.forced;
    el('undAudio').checked=initial.keepUndAudio!==false;el('onlyTrack').checked=initial.keepOnlyTrack!==false;
    const entries=[],byCode=new Map();
    function add(name,codes){
        const key=codes[0].toLowerCase();if(byCode.has(key))return;
        const row={key,name,codes:codes.map(c=>c.toLowerCase())};entries.push(row);
        for(const c of row.codes)byCode.set(c,row);
    }
    for(const l of catalog)add(l.Name,l.Codes);
    const popular=POPULAR.map(c=>byCode.get(c)).filter(Boolean);
    const state={};
    for(const k of types){
        const rule=initial[k], codes=rule==='*'||rule==='none'?[]:rule.split(',').map(t=>t.trim());
        for(const c of codes)if(!byCode.has(c.toLowerCase()))add(c,[c]);
        // Preserve the imported spelling while using canonical keys for checkbox identity.
        state[k]={mode:rule==='*'?'all':rule==='none'?'none':'selected',chosen:new Map(codes.map(c=>[byCode.get(c.toLowerCase()).key,c]))};
    }
    el('type').replaceChildren(...types.map(k=>new Option(labels[k],k)));
    let type='audio', autoName=!initial.name.trim();
    el('type').value=type;
    function updateName(){
        if(!autoName)return;
        const parts=[];
        for(const k of types){
            const {mode,chosen}=state[k];
            if(mode==='none')parts.push('No '+k);
            if(mode==='selected'){
                const names=[...chosen.keys()].map(key=>byCode.get(key).name);
                parts.push((names.join(' + ')||'Selected')+' '+k);
            }
        }
        if(state.subtitles.mode!=='none'&&el('forced').checked)parts.push('Include forced subtitles');
        el('name').value=parts.join(' · ')||'Keep all tracks';
    }
    el('name').oninput=()=>{autoName=!el('name').value.trim();updateName();};
    function summarize(){
        updateName();el('forced').disabled=state.subtitles.mode==='none';
        el('summary').replaceChildren(...types.map(k=>{
            const {mode,chosen}=state[k],line=document.createElement('div');
            line.textContent=labels[k]+': '+(mode==='all'?'All':mode==='none'?'None':[...chosen].map(([key])=>byCode.get(key).name).join(', ')||'Choose languages')+(k==='audio'&&mode==='selected'&&el('undAudio').checked?' · include undetermined':'')+(mode==='selected'&&el('onlyTrack').checked?' · keep sole track':'')+(k==='subtitles'&&mode!=='none'&&el('forced').checked?' · include forced subtitles':'');return line;
        }));
    }
    function renderList(){
        const q=el('search').value.trim().toLowerCase(),chosen=state[type].chosen;
        const pool=el('allLang').checked?entries:popular;let matches=pool.filter(l=>!q||l.name.toLowerCase().includes(q)||l.codes.some(c=>c.includes(q)));
        if(q){const exact=l=>l.codes.includes(q)||l.name.toLowerCase()===q;matches=[...matches.filter(exact),...matches.filter(l=>!exact(l))];}
        else matches=[...matches.filter(l=>chosen.has(l.key)),...matches.filter(l=>!chosen.has(l.key))];
        const results=el('results');

        results.onscroll=null;results.replaceChildren();results.scrollTop=0;
        function makeRow(l){
            const label=document.createElement('label');label.className='checkboxContainer';label.style.cssText='display:flex;align-items:center;height:2.6em;margin:0;box-sizing:border-box';
            label.innerHTML='<input is="emby-checkbox" type="checkbox"><span></span>';
            label.querySelector('span').textContent=l.name+' ('+l.codes.join(' / ')+')';
            const check=label.querySelector('input');check.checked=chosen.has(l.key);
            check.onchange=()=>{if(check.checked)chosen.set(l.key,l.key);else chosen.delete(l.key);summarize();};
            return label;
        }
        el('langCount').textContent=(el('allLang').checked?'All':'Popular')+' languages ('+(q?matches.length+' of ':'')+pool.length+')';
        if(!matches.length){results.textContent='No matching languages.';return;}
        const rowHeight=42;
        const space=document.createElement('div');
        space.style.cssText='position:relative;height:'+(matches.length*rowHeight)+'px';
        results.append(space);
        let first=-1,last=-1;
        function paint(){
            const top=Math.max(0,Math.floor(results.scrollTop/rowHeight)-6);
            const end=Math.min(matches.length,Math.ceil((results.scrollTop+results.clientHeight)/rowHeight)+8);
            if(first===top && last===end)return;
            first=top;last=end;
            const fragment=document.createDocumentFragment();
            for(let i=top;i<end;i++){
                const row=makeRow(matches[i]);
                row.style.cssText='position:absolute;left:0;right:0;display:flex;align-items:center;box-sizing:border-box;margin:0;height:'+rowHeight+'px;top:'+(i*rowHeight)+'px';
                fragment.append(row);
            }
            space.replaceChildren(fragment);
        }
        results.onscroll=paint;
        paint();requestAnimationFrame(paint);
    }
    function renderType(){
        const modes=[new Option('Keep all','all'),new Option('Keep selected languages','selected')];
        if(type==='subtitles')modes.push(new Option('Keep none','none'));
        el('mode').replaceChildren(...modes);el('mode').value=state[type].mode;
        el('picker').hidden=state[type].mode!=='selected';
        if(!el('picker').hidden)renderList();summarize();
    }
    el('type').onchange=()=>{type=el('type').value;el('search').value='';renderType();};
    el('mode').onchange=()=>{state[type].mode=el('mode').value;renderType();};
    el('search').oninput=el('allLang').onchange=renderList;
    el('undAudio').onchange=el('onlyTrack').onchange=el('forced').onchange=summarize;
    function draft(){
        const p={video:'*',name:el('name').value.trim(),forced:el('forced').checked,keepUndAudio:el('undAudio').checked,keepOnlyTrack:el('onlyTrack').checked};
        for(const k of types){const st=state[k];p[k]=st.mode==='all'?'*':st.mode==='none'?'none':[...st.chosen.values()].join(',');}
        validate(p);return p;
    }
    el('cancel').onclick=()=>helper.close(d);
    el('export').onclick=()=>{try{download(draft());}catch(e){el('feedback').textContent=e.message;}};
    el('save').onclick=async()=>{
        el('save').disabled=true;
        try{
            const p=draft(),cfg=await ApiClient.getPluginConfiguration(id);
            if(p.name==='Keep all'&&(p.audio!=='*'||p.subtitles!=='*'||p.forced||!p.keepUndAudio||!p.keepOnlyTrack))throw Error('Choose a different name. Keep all is the built-in preset.');
            const all=stored(cfg);cfg.Presets=JSON.stringify([...all.filter(x=>x.name!==p.name),p]);cfg.Active=p.name;
            await ApiClient.updatePluginConfiguration(id,cfg);await load();helper.close(d);
            $('notice').textContent='Saved and active: '+p.name;
        }catch(e){el('feedback').textContent=await errorText(e);}
        finally{el('save').disabled=false;}
    };
    renderType();helper.open(d);
 }
 bind('new','click',()=>editor({...neutral,name:''},'New preset'));
 bind('edit','click',()=>editor(selected(),'Edit preset'));
 bind('export','click',()=>download(selected()));
 bind('choose','click',()=>$('import').click());
 bind('import','change',async()=>{const file=$('import').files[0];$('import').value='';if(!file)return;
    const p=JSON.parse(await file.text());validate(p);await editor(p,'Import preset');
 });
 const ui=window.MKVRemuxUI;
 bind('options','click',()=>ui.settings(true));
 bind('logs','click',()=>ui.logs());
 bind('presets','change',()=>{$('deletePreset').disabled=$('presets').value==='Keep all';});
 bind('deletePreset','click',async()=>{const name=selected().name;if(name==='Keep all'||!await ui.confirm('Delete preset?',name+' will be removed.','Delete preset'))return;
    const cfg=await ApiClient.getPluginConfiguration(id);cfg.Presets=JSON.stringify(stored(cfg).filter(p=>p.name!==name));if(cfg.Active===name)cfg.Active='Keep all';await ApiClient.updatePluginConfiguration(id,cfg);await load();
 });
 let lastJobs='',poll,sequence=0,applied=0;
 async function jobs(){
    const request=++sequence,data=await get('Jobs');if(request<applied)return;applied=request;
    $('clearAll').disabled=!data.some(ui.clearable);
    const signature=JSON.stringify(data);if(signature===lastJobs)return;lastJobs=signature;
    const list=$('jobs'),open=new Set([...list.querySelectorAll('article')].filter(e=>e.querySelector('details')?.open).map(e=>e.dataset.ticket));list.replaceChildren();
    if(!data.length){list.textContent='No jobs yet.';return;}
    const summary=ui.el(list,'p');summary.textContent=['Running','Pending','Finished'].map(s=>data.filter(j=>j.Status===s).length+' '+({Pending:'queued',Finished:'completed'}[s]||'running')).join(' · ');
    for(const j of data){const card=ui.el(list,'article','','mkvJob');card.style.cssText='border:1px solid #8886;border-radius:.65em;padding:.8em 1em;margin:.6em 0';card.dataset.ticket=j.Ticket;ui.renderJob(card,j,jobs,true);if(open.has(j.Ticket))card.querySelector('details').open=true;}
 }
 bind('clearAll','click',async()=>{await ui.post('Jobs/Clear',{All:true});await jobs();});
 bind('reload','click',jobs);view.addEventListener('viewshow',()=>{clearInterval(poll);Promise.all([load(),jobs()]).catch(async e=>$('notice').textContent=await errorText(e));poll=setInterval(()=>{if(view.isConnected&&view.offsetWidth)jobs().catch(()=>{});else clearInterval(poll);},2000);});
};});
