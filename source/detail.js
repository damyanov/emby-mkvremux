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
