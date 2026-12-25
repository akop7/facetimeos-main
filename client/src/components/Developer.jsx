'use client';

import { useEffect, useEffectEvent, useRef, useState } from 'react';

const actions = {review:'Review code',explain:'Ask about code',fix:'Suggest an edit',docs:'Write documentation',diagram:'Map architecture',issue:'Draft GitHub issue'};
const field='w-full rounded-lg border border-white/20 bg-[#182039] p-2 text-white';
const button='rounded-lg bg-white/10 px-3 py-2 hover:bg-white/20 disabled:opacity-40';
const validRepo = s => /^[\w-]+\/[\w.-]+$/.test(s) && !['.','..'].includes(s.split('/')[1]);

async function github(repo,path) {
  if(!validRepo(repo)) throw Error('Enter a public owner/repository.');
  const r=await fetch('https://api.github.com/repos/'+repo+path,{credentials:'omit'});
  if(!r.ok) throw Error(r.status===403?'GitHub rate limit reached. Try later.':'Could not read that public repository.');
  return r.json();
}

async function readBlob(repo,file) {
  const blob=await github(repo,'/git/blobs/'+file.sha);
  const source=new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(atob(blob.content),c=>c.charCodeAt(0)));
  return {path:file.path,source};
}

function layout(i) {
  return {x:i%2 ? .76 : .24,y:.15+Math.floor(i/2)*.34};
}

function Diagram({preview,workspace,notify}) {
  const {nodes,edges}=preview;
  const [added,setAdded]=useState(false);
  function share(){
    if(!workspace.draw || added) return;
    const strokes=[];
    function add(tool,points,text) {
      strokes.push({tool,points,...(text?{text}:{}),color:'#818cf8',width:2,
        by:workspace.peerId,byName:workspace.displayName,at:Date.now()});
    }
    for(const [a,b] of edges) {
      const p=layout(a), q=layout(b);
      const dx=q.x-p.x,dy=q.y-p.y;
      const scale=1/Math.max(Math.abs(dx)/.19,Math.abs(dy)/.095);
      const end={x:q.x-dx*scale,y:q.y-dy*scale};
      add('line',[{x:p.x+dx*scale,y:p.y+dy*scale},end]);
      const angle=Math.atan2(dy,dx);
      for(const tilt of [-.5,.5]) add('line',[end,{x:end.x-.025*Math.cos(angle+tilt),y:end.y-.025*Math.sin(angle+tilt)}]);
    }
    nodes.forEach((label,i)=>{
      const {x,y}=layout(i);
      add('rectangle',[{x:x-.19,y:y-.09},{x:x+.19,y:y+.09}]);
      add('text',[{x:x-.17,y:y-.035}],label.slice(0,16));
      if(label.length>16) add('text',[{x:x-.17,y:y+.01}],label.slice(16));
    });
    workspace.sharedWhiteboard.push(strokes);
    setAdded(true);workspace.showBoard();notify('Diagram added to the shared whiteboard.');
  }
  return <>
    <svg viewBox="0 0 340 218" role="img" aria-label="Proposed architecture" className="w-full rounded-lg bg-slate-950">
      <defs><marker id="orbit-tip" markerWidth="5" markerHeight="5" refX="4" refY="2.5" orient="auto"><path d="M0 0L5 2.5L0 5Z" fill="#a5b4fc"/></marker></defs>
      {edges.map(([a,b],i)=>{
        const p=layout(a),q=layout(b),dx=q.x-p.x,dy=q.y-p.y;
        const k=1/Math.max(Math.abs(dx)/.20,Math.abs(dy)/.102);
        return <line key={i} x1={p.x*340} y1={p.y*218} x2={(q.x-dx*k)*340} y2={(q.y-dy*k)*218} stroke="#a5b4fc" strokeWidth="2" markerEnd="url(#orbit-tip)"/>;
      })}
      {nodes.map((n,i)=><g key={i} transform={'translate('+layout(i).x*340+' '+layout(i).y*218+')'}>
        <rect x="-65" y="-20" width="130" height="40" rx="8" fill="#243057" stroke="#818cf8"/>
        <text fontSize="11" textAnchor="middle" fill="white"><tspan x="0" y={n.length>16?-2:4}>{n.slice(0,16)}</tspan><tspan x="0" y="12">{n.slice(16)}</tspan></text>
      </g>)}
    </svg>
    {workspace.draw && <button className={button} disabled={added} onClick={share}>{added?'Added to board':'Add to shared whiteboard'}</button>}
  </>;
}

export default function Developer({socket,workspace,notify}) {
  const [action,choose]=useState('review');
  const [source,setSource]=useState(workspace.code?'editor':'repo');
  const [repo,setRepo]=useState('akop7/facetimeos-main');
  const [tree,setTree]=useState([]);
  const [filter,search]=useState('');
  const [selected,select]=useState([]);
  const [question,ask]=useState('');
  const [includeNotes,include]=useState(false);
  const [preview,setPreview]=useState(null);
  const [busy,wait]=useState('');
  const [error,warn]=useState('');
  const [live,watch]=useState(false);
  const lastReview=useRef(0);
  const review=useEffectEvent(()=>{
    if (!busy && socket?.connected && workspace.code && live && source==='editor' && action==='review') {
      lastReview.current=Date.now();
      run();
    }
  });
  useEffect(()=>{
    const y=workspace.sharedCode;
    if(!live || !y || !workspace.code || action!=='review' || source!=='editor') return;
    let timer;
    function changed(){
      clearTimeout(timer);
      timer=setTimeout(()=>review(),Math.max(4000,lastReview.current+60000-Date.now()));
    }
    y.observe(changed);
    return ()=>{clearTimeout(timer);y.unobserve(changed);};
  },[live,workspace.sharedCode,workspace.code,source,action]);

  async function run(load=false){
    if(busy) return;
    warn('');setPreview(null);wait(load?'Reading repository…':'Preparing a private preview…');
    try{
      if(load){
        const result=await github(repo,'/git/trees/HEAD?recursive=1');
        const files=result.tree.filter(f=>f.type==='blob' && f.size<=30000 && f.path.length<=220 &&
          /\.(jsx?|tsx?|py|java|cpp|go|rs|css|html|md|sql|c|cs|rb|swift|kt|php|ya?ml)$/i.test(f.path));
        setTree(files);select([]);search('');
        if(!files.length) warn('No supported files under 30 KB found.');
        return;
      }
      const editor=source==='editor';
      const language=workspace.sharedMeta?.get('codeLanguage') || 'javascript';
      const code=workspace.sharedCode?.toString() || '';
      if(editor && (!workspace.code || !code.trim())) throw Error('Open the code editor and add code first.');
      if(!editor && !selected.length) throw Error('Select one or more files.');
      if(!socket?.connected) throw Error('Reconnect to the room.');
      const ext=({python:'py',javascript:'js',typescript:'ts'})[language]||language;
      const files=editor?[{path:'editor.'+ext,source:code}]:await Promise.all(selected.map(f=>readBlob(repo,f)));
      if(files.reduce((n,f)=>n+f.source.length,0)>30000) throw Error('Select less than 30,000 characters.');
      const data=await socket.timeout(95000).emitWithAck('orbit-developer',{editor,action,files,question,includeNotes});
      if(data.error) throw Error(data.error);
      setPreview({...data,action,original:editor?code:null,language,repo});
    }catch(e){ warn(e.message); }finally{ wait(''); }
  }

  function apply(){
    const y=workspace.sharedCode;
    if(!workspace.edit || !y?.doc || y.toString()!==preview.original ||
       (workspace.sharedMeta?.get('codeLanguage')||'javascript')!==preview.language) {
      warn('The editor changed. Generate a new suggestion.');return;
    }
    y.doc.transact(()=>{y.delete(0,y.length); y.insert(0,preview.code);},'orbit-approved');
    setPreview(null);notify('Applied the reviewed change to the room.');
  }

  return <details onToggle={e=>{if(!e.currentTarget.open)watch(false);}} className="rounded-lg border border-cyan-300/25 bg-cyan-400/10 p-2">
    <summary className="cursor-pointer font-semibold text-cyan-100">Developer · Code &amp; GitHub</summary>
    <div className="mt-3 space-y-2 text-xs">
      <select aria-label="Developer action" className={field} value={action} disabled={!!busy} onChange={e=>{choose(e.target.value);setPreview(null);if(e.target.value==='fix')setSource('editor');}}>
        {Object.entries(actions).map(([key,label])=><option key={key} disabled={key==='fix'&&!workspace.edit} value={key}>{label}</option>)}
      </select>
      <select aria-label="Source" className={field} disabled={!!busy || action==='fix'} value={source} onChange={e=>{setSource(e.target.value);setPreview(null);}}>
        <option value="editor" disabled={!workspace.code}>Shared editor</option><option value="repo">Public GitHub files</option>
      </select>
      {(source==='repo' || action==='issue') && <input disabled={!!busy} aria-label="GitHub repository" className={field} value={repo} onChange={e=>{setRepo(e.target.value.trim());select([]);setTree([]);setPreview(null);}}/>}
      {source==='repo' && <>
        <button className={button} disabled={!!busy} onClick={()=>run(true)}>Browse files</button>
        {tree.length>0 && <>
          <input className={field} placeholder="Filter paths" value={filter} onChange={e=>search(e.target.value)}/>
          <div className="max-h-36 overflow-auto">
            {tree.filter(f=>f.path.toLowerCase().includes(filter.toLowerCase())).map(f=><label key={f.path} className="block break-all py-1">
              <input type="checkbox" checked={selected.includes(f)} disabled={!!busy || (!selected.includes(f)&&selected.length>=5)}
                onChange={e=>select(e.target.checked?[...selected,f]:selected.filter(x=>x!==f))}/> {f.path}
            </label>)}
          </div><small>{selected.length}/5 files selected · 30k characters total</small>
        </>}
      </>}
      <textarea className={field} maxLength={800} placeholder="What should Orbit focus on?" value={question} onChange={e=>ask(e.target.value)}/>
      {source==='editor' && action==='review' && <label className="block"><input type="checkbox" checked={live} onChange={e=>watch(e.target.checked)}/> Auto-review shared edits after a pause · once per minute</label>}
      <label className="block"><input type="checkbox" checked={includeNotes} onChange={e=>include(e.target.checked)}/> Include my last 20 transcript lines</label>
      <p className="text-slate-300">Selected code goes to AWS in the EU. Remove secrets first. Suggestions are private until you share them.</p>
      <button disabled={!!busy} className={button} onClick={()=>run()}>{busy||'Generate preview'}</button>
      {error && <p role="alert" className="text-orange-200">{error}</p>}
      {preview && <article className="space-y-2 break-words">
        <b>{actions[preview.action]} · Preview</b>
        <div className="whitespace-pre-wrap">{preview.answer}</div>
        <small className="block text-cyan-200">{preview.refs.join(' · ')}</small>
        <button className={button} onClick={()=>navigator.clipboard.writeText(preview.answer).then(()=>notify('Copied.')).catch(()=>warn('Select the text to copy it.'))}>Copy response</button>
        {preview.action==='docs' && <button className={button} onClick={()=>{
          const link=document.createElement('a');
          link.href=URL.createObjectURL(new Blob([preview.answer],{type:'text/markdown'}));
          link.download='Orbit-documentation.md';link.click();
          setTimeout(()=>URL.revokeObjectURL(link.href),1000);
        }}>Download Markdown</button>}
        {preview.code && <>
          <details><summary>Original</summary><pre className="overflow-auto">{preview.original}</pre></details>
          <b className="block">Proposed replacement</b>
          <pre className="max-h-64 overflow-auto rounded bg-black/40 p-2">{preview.code}</pre>
          <button disabled={!workspace.edit} className={button} onClick={apply}>Replace shared code</button>
        </>}
        {preview.nodes?.length>0 && <Diagram preview={preview} workspace={workspace} notify={notify}/>}
        {preview.title && <>
          <label className="block">Title<input className={field} value={preview.title} onChange={e=>setPreview({...preview,title:e.target.value})}/></label>
          <label className="block">Issue body<textarea className={field+' h-36'} value={preview.answer} onChange={e=>setPreview({...preview,answer:e.target.value})}/></label>
          {validRepo(preview.repo) ? <a className="block rounded-lg bg-indigo-600 px-3 py-2" target="_blank" rel="noreferrer" href={'https://github.com/'+preview.repo+'/issues/new?'+new URLSearchParams({title:preview.title,body:preview.answer})}>Review on GitHub · {preview.repo} ↗</a> : <p>Enter owner/repository before drafting.</p>}
          <small>Opening sends the draft to GitHub. Check for private details before continuing. Submit there to publish.</small>
        </>}
      </article>}
    </div>
  </details>;
}
