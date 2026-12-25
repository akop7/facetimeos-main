'use client';

import { useEffect, useRef, useState } from 'react';

const button = 'rounded-lg bg-white/10 px-3 py-2 hover:bg-white/20 disabled:opacity-40';
const field = 'w-full rounded-lg border border-white/20 bg-black/30 px-3 py-2 text-white placeholder:text-slate-300';

export default function OrbitMemory({ socket, lineCount }) {
  const [name, setName] = useState('');
  const [user, setUser] = useState('');
  const [title, setTitle] = useState('');
  const [query, setQuery] = useState('');
  const [result, setResult] = useState(null);
  const [sources, setSources] = useState([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [remove, confirmRemove] = useState(null);
  const generation = useRef(0);

  function lock() {
    generation.current++;
    if (socket?.connected) socket.emit('orbit-memory',{action:'lock'},()=>{});
    setUser(''); setName(''); setResult(null); setSources([]); setQuery('');
    setTitle(''); setBusy(''); setError(''); confirmRemove(null);
  }
  useEffect(() => {
    if (!socket) return;
    socket.on('disconnect',lock);
    return () => {
      socket.off('disconnect',lock);
      generation.current++;
      if (socket.connected) socket.emit('orbit-memory',{action:'lock'},()=>{});
    };
  },[socket]);
  useEffect(() => {
    if (!user) return;
    const timer = setTimeout(lock, 30*60*1000);
    return () => clearTimeout(timer);
  },[user]);

  async function run(action, fileOrId) {
    if (busy || !socket?.connected) return;
    const version = generation.current;
    setBusy(action); setError('');
    async function call(data) {
      if (version !== generation.current) throw Error('Locked');
      const response = await socket.timeout(115000).emitWithAck('orbit-memory',data);
      if (version !== generation.current) throw Error('Locked');
      if (response.locked) { lock(); throw Error('Locked'); }
      if (response.error) throw Error(response.error);
      return response;
    }
    try {
      if (action === 'login' || action === 'register') {
        if (!window.PublicKeyCredential?.parseCreationOptionsFromJSON || !PublicKeyCredential.prototype.toJSON)
          throw Error('Use an updated passkey-compatible browser.');
        const {options} = await call({action,name});
        const cred = action === 'register'
          ? await navigator.credentials.create({publicKey:PublicKeyCredential.parseCreationOptionsFromJSON(options)})
          : await navigator.credentials.get({publicKey:PublicKeyCredential.parseRequestOptionsFromJSON(options)});
        const data = await call({action:'verify',credential:cred.toJSON()});
        setUser(data.name);
        setSources((await call({action:'list'})).sources);
      } else if (action === 'search') {
        setResult(null);
        setResult(await call({action,query}));
      } else {
        let payload = {action:'save',kind:'meeting',title:title.trim() || 'Meeting '+new Date().toLocaleString()};
        if (action === 'delete') payload={action,id:fileOrId};
        if (action === 'file') {
          const file=fileOrId;
          if (file.size>1048576) throw Error('Choose a file up to 1 MB.');
          const pdf=/\.pdf$/i.test(file.name);
          if (!pdf && !/\.(txt|md)$/i.test(file.name)) throw Error('Choose PDF, TXT or Markdown.');
          let data;
          if (pdf) {
            const bytes=new Uint8Array(await file.arrayBuffer());
            let binary='';
            for(let i=0;i<bytes.length;i+=8192) binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
            data=btoa(binary);
          } else data=await file.text();
          payload={action:'save',title:file.name,kind:pdf?'pdf':'text',data};
        }
        const data=await call(payload);
        setSources(data.sources); setResult(null); confirmRemove(null); setTitle('');
      }
    } catch(e) {
      if(version===generation.current) setError(e.name==='NotAllowedError'?'Passkey cancelled or unavailable.':e.message);
    } finally { if(version===generation.current) setBusy(''); }
  }

  return <div className="space-y-3 rounded-xl border border-indigo-300/25 bg-indigo-950/35 p-3 text-xs">
    <div className="flex items-center justify-between gap-2"><b className="truncate text-sm">{user || 'Private memory'}</b>
      {user && <button className={button} onClick={lock}>Lock</button>}</div>
    {!user ? <>
      <p>Search your saved meetings and documents. Only your passkey opens this workspace. Keep a synced copy of the passkey for recovery.</p>
      <button className={button} disabled={!!busy} onClick={()=>run('login')}>Unlock with passkey</button>
      <details><summary className="cursor-pointer text-indigo-200">Create a workspace</summary>
        <input className={field+' my-2'} placeholder="Workspace name" value={name} maxLength={48} onChange={e=>setName(e.target.value)}/>
        <button disabled={!!busy || !name.trim()} className={button} onClick={()=>run('register')}>Create passkey</button>
      </details>
    </> : <>
      <form className="space-y-2" onSubmit={e=>{e.preventDefault();run('search');}}>
        <input className={field} placeholder="Ask across saved sources" value={query} maxLength={500} onChange={e=>setQuery(e.target.value)}/>
        <button className={button} disabled={!!busy || !query.trim() || !sources.length}>Ask memory</button>
      </form>
      {result && <article className="space-y-2 break-words"><p className="whitespace-pre-wrap">{result.answer}</p>
        {result.hits.map((h,i)=><details key={i} className="rounded-lg bg-black/20 p-2">
          <summary className="cursor-pointer text-indigo-100">[{i+1}] {h.title} · {h.ref}</summary>
          <small>Saved {h.date} UTC</small><p className="whitespace-pre-wrap">{h.text}</p></details>)}</article>}
      <p>Saved text goes to AWS in the EU and stays on the meeting server until deleted. Closing Orbit locks memory.</p>
      {lineCount>0 && <><input className={field} placeholder="Meeting title (optional)" value={title} maxLength={100} onChange={e=>setTitle(e.target.value)}/>
        <button className={button} disabled={!!busy} onClick={()=>run('save')}>Save {lineCount} transcript lines</button></>}
      <label className="block">Import PDF, TXT or MD · 1 MB / 30k characters
        <input type="file" className="mt-1 block w-full file:rounded file:bg-white/15 file:px-2 file:py-1" disabled={!!busy} accept=".pdf,.txt,.md" onChange={e=>{
          const file=e.target.files?.[0]; e.target.value=''; if(file) run('file',file);
        }}/></label>
      <b className="block">{sources.length} saved sources</b>
      {sources.map(s=><div key={s.id} className="flex items-center gap-2 border-t border-white/10 pt-2">
        <span className="min-w-0 flex-1 break-words">{s.title}<small className="block">{s.date.slice(0,10)}</small></span>
        {remove===s.id ? <><button disabled={!!busy} onClick={()=>run('delete',s.id)}>Confirm delete</button><button onClick={()=>confirmRemove(null)}>Cancel</button></> :
          <button disabled={!!busy} onClick={()=>confirmRemove(s.id)}>Delete</button>}
      </div>)}
    </>}
    {busy && <p role="status">{['file','save'].includes(busy)?'Indexing source…':'Working…'}</p>}
    {error && <p role="alert" className="text-orange-200">{error}</p>}
  </div>;
}
