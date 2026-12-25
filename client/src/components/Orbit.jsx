'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import OrbitMemory from './OrbitMemory';
import OrbitLive from './OrbitLive';
import Developer from './Developer';

export default function Orbit({ socket, host, stream, audible, roomId, peers, visible, notify, mount, dismissPanel, workspace }) {
  const [access, setAccess] = useState({});
  const previous = useRef({});
  const [open, show] = useState(null);
  const floating = open === 'stage';
  const launcher = useRef(null);
  const [meeting, setMeeting] = useState(null);
  const [chat, setChat] = useState([]);
  const [text, edit] = useState('');
  const [error, warn] = useState('');
  const [busy, wait] = useState(false);
  const [listening, listen] = useState(false);
  const capture = useRef(null);
  const track = stream?.getAudioTracks()[0];
  const lines = meeting?.lines || [];
  const active = meeting && !meeting.ended;
  const report = meeting?.report;

  function stop() {
    const ctx = capture.current;
    capture.current = null;
    if (ctx) {
      ctx.close();
      if (socket?.connected) socket.emit('orbit-stop');
    }
    listen(false);
  }
  useEffect(() => {
    if (!socket) return;
    function update(value) {
      setMeeting(value);
      if (value.ended) stop();
    }
    function permissions(value) {
      if (value.pending?.some(id => !previous.current.pending?.includes(id))) notify('Orbit access requested. Open People → Orbit AI.');
      if (previous.current.requested && !value.requested) notify(value.allowed ? 'Orbit approved. Open People → Orbit AI.' : 'Orbit request declined.');
      if (previous.current.allowed && !value.allowed) notify('Orbit access ended.');
      previous.current = value;
      setAccess(value);
      if (!value.allowed) {
        stop();
        setMeeting(null);
        setChat([]);
        edit('');
      }
    }
    socket.on('orbit-access',permissions);
    socket.on('orbit-state', update);
    socket.on('orbit-error', warn);
    socket.on('orbit-stopped', stop);
    socket.on('disconnect', stop);
    const sync = () => socket.emit('orbit', { action: 'sync' }, () => {});
    sync();
    const retry = setTimeout(sync, 1500);
    return () => {
      clearTimeout(retry);
      socket.off('orbit-access',permissions);
      socket.off('orbit-state', update);
      socket.off('orbit-error', warn);
      socket.off('orbit-stopped', stop);
      socket.off('disconnect', stop);
      stop();
    };
  }, [socket,host,notify]);
  useEffect(() => {
    if (!audible) stop();
    track?.addEventListener('ended', stop);
    return () => {
      track?.removeEventListener('ended', stop);
      stop();
    };
  }, [track, audible]);

  useEffect(() => {
    if (!open) stop();
    if (open === 'people' && !visible) show(null);
  }, [visible,open]);

  useEffect(() => {
    if (!floating) return;
    function escape(event) {
      if (event.key === 'Escape') {
        show(null);
        launcher.current?.focus();
      }
    }
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [floating]);

  async function send(action,target) {
    if (!socket?.connected || busy) return;
    warn('');
    wait(true);
    try {
      if (action === 'listen') {
        if (!track?.enabled || track.readyState !== 'live') throw Error('Unmute your microphone first.');
        const ctx = new AudioContext({sampleRate:16000});
        capture.current = ctx;
        await ctx.resume();
        await ctx.audioWorklet.addModule('/orbit-pcm.js');
        if (capture.current !== ctx) return;
        const node = new AudioWorkletNode(ctx, 'orbit-pcm');
        node.port.onmessage = e => {
          if (capture.current === ctx && socket.connected && track.enabled)
            socket.volatile.emit('orbit-pcm', e.data);
        };
        ctx.createMediaStreamSource(new MediaStream([track])).connect(node);
        node.connect(ctx.destination);
        listen(true);
      }
      const result = await socket.timeout(28000).emitWithAck('orbit', {action, target, text: ['ask','note'].includes(action) ? text : ''});
      if (result.error) throw Error(result.error);
      if (action === 'start') { setChat([]); edit(''); }
      if (action === 'ask') setChat(old => [...old.slice(-9), {question:text,...result}]);
      if (action === 'ask' || action === 'note') edit('');
    } catch (err) {
      if (action === 'listen') stop();
      warn(err.message);
    } finally { wait(false); }
  }

  function download() {
    const data = [report?.source, report?.text, 'Transcript • UTC', ...lines].filter(Boolean).join('\n\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([data], {type:'text/plain;charset=utf-8'}));
    link.download = 'Orbit-' + roomId + '.txt';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  const button = 'rounded-lg bg-white/10 px-3 py-2 hover:bg-white/20 disabled:opacity-40';
  const status = listening ? 'Transcribing your mic' : access.pending?.length ? access.pending.length+' access requests' : 'Private assistant';
  const content = <section className="orbit-content flex flex-col gap-3 px-4 pb-4">
      {host && peers.size > 0 && <div className="space-y-2">
        <b className="text-xs text-slate-300">Meeting access</b>
        {[...peers].map(([id,peer])=>{
          const allowed = access.granted?.includes(id);
          const pending = access.pending?.includes(id);
          return <div key={id} className="flex items-center gap-2 text-xs">
            <span className="min-w-0 flex-1 truncate">{peer.displayName}{pending?' · Requested':''}</span>
            {pending && <button className={button} onClick={()=>send('revoke',id)}>Decline</button>}
            <button className={button} disabled={busy} onClick={()=>send(allowed?'revoke':'grant',id)}>{allowed?'Revoke':'Allow Orbit'}</button>
          </div>;
        })}
      </div>}
      {!access.allowed ? <button disabled={!socket || busy || access.requested} className={button} onClick={()=>send('request')}>{access.requested?'Waiting for host':'Request Orbit access'}</button> : <>
      <Developer socket={socket} workspace={workspace} notify={notify} />
      <details className="rounded-lg border border-indigo-300/25 bg-indigo-400/10 p-2">
        <summary className="cursor-pointer font-semibold text-indigo-100">Memory · Meetings &amp; files</summary>
        <OrbitMemory socket={socket} lineCount={lines.length}/>
      </details>
      <p className="text-xs leading-5 text-slate-300">Only you see these notes, answers and minutes. Orbit uses your notes and your own opt-in mic. Audio is processed in Stockholm, text in the EU. Save to Memory or download before leaving.</p>
      {!active && <button disabled={!socket || busy} className={button} onClick={()=>send('start')}>{meeting?.ended?'New private session':'Start private Orbit'}</button>}
      {active && <>
        <p>{meeting.speakers.length ? 'Sharing audio: '+meeting.speakers.join(', ') : 'No microphones shared'}</p>
        {listening ? <button className="rounded-lg bg-red-700 p-2" onClick={stop}>Stop sharing my microphone</button> :
          <button disabled={busy || !audible} className={button} onClick={()=>send('listen')}>{audible?'Allow transcription of my mic · English':'Unmute to share your mic'}</button>}
        <small>Muting or closing Orbit stops transcription. Restart after unmuting or after 15 minutes.</small>
      </>}
      {meeting && <div><b>Transcript · UTC · {lines.length}/400</b>
        <div className="mt-1 max-h-32 overflow-auto break-words text-slate-300" aria-live="polite">
          {lines.slice().reverse().map((line,i)=><p key={lines.length-i}>{line}</p>)}
        </div></div>}
      {report && <article className="whitespace-pre-wrap break-words"><b>{meeting.ended?'Meeting minutes':'Live summary'} · {report.source}</b><p>{report.text}</p></article>}
      {active ? <OrbitLive socket={socket} board={workspace.sharedWhiteboard} listening={listening}
        history={chat} record={msg=>setChat(old=>[...old.slice(-9),msg])}/> :
        chat.map((msg,i)=><article key={i} className="whitespace-pre-wrap break-words"><b>{msg.question}</b><p>{msg.text}</p></article>)}
      {active && <>
        <textarea value={text} maxLength={500} onChange={e=>edit(e.target.value)} placeholder="Ask a question or add a private note" className="min-h-16 rounded-lg border border-white/20 bg-black/20 p-2"/>
        <div className="flex flex-wrap gap-2">
          <button className={button} disabled={busy || !text.trim()} onClick={()=>send('ask')}>Ask Orbit</button>
          <button className={button} disabled={busy || !text.trim()} onClick={()=>send('note')}>Add note</button>
          <button className={button} disabled={busy || !lines.length} onClick={()=>send('summary')}>Summarize</button>
          <button className={button} disabled={busy} onClick={()=>send('finish')}>Finish Orbit</button>
        </div>
      </>}
      {!!lines.length && <button className={button} onClick={download}>Download notes</button>}
      </>}
      {busy && <p role="status">Working…</p>}
      {error && <p role="alert" className="text-orange-300">{error}</p>}
    </section>;
  return <>
    {mount && createPortal(<>
      <button ref={launcher} type="button" className="orbit-launch" aria-expanded={floating}
        onClick={() => { dismissPanel(); show(floating ? null : 'stage'); }}>
        <svg width="23" height="23" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="7.5" stroke="#b7aeff" strokeWidth="1.6"/>
          <ellipse cx="12" cy="12" rx="11" ry="4" transform="rotate(-35 12 12)" stroke="#81e8ff" strokeWidth="1.5"/>
          <circle cx="12" cy="12" r="2.6" fill="white"/>
        </svg>
        Orbit AI
        {listening && <span className="h-2 w-2 rounded-full bg-red-400" aria-label="Transcribing" />}
        <span aria-hidden="true">{floating?'⌃':'⌄'}</span>
      </button>
      {floating && <aside className="orbit-glass" aria-label="Private Orbit chat">
        <header className="flex items-center justify-between px-4 py-3">
          <div><b>Orbit AI</b><small className="block text-indigo-100">{status}</small></div>
          <button type="button" aria-label="Close Orbit" className="rounded-full px-3 py-2 hover:bg-white/15"
            onClick={()=>{show(null); launcher.current?.focus();}}>✕</button>
        </header>
        {content}
      </aside>}
    </>, mount)}
    <aside className="max-h-[65%] shrink-0 overflow-y-auto border-b border-white/10 text-sm text-white">
      <button aria-expanded={open==='people'} onClick={()=>show(open==='people'?null:'people')} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-white/5">
        <span className="grid h-9 w-9 place-items-center rounded-full bg-indigo-500/25 text-xl text-indigo-200">◎</span>
        <span className="flex-1"><b>Orbit AI</b><small className="block text-slate-300">{status}</small></span>
        <span>{open==='people'?'−':'+'}</span>
      </button>
      {open==='people' && content}
    </aside>
  </>;
}
