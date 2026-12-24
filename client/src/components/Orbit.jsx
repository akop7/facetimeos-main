'use client';

import { useEffect, useRef, useState } from 'react';

export default function Orbit({ socket, host, stream, audible, roomId }) {
  const [open, show] = useState(false);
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
    socket.on('orbit-state', update);
    socket.on('orbit-error', warn);
    socket.on('orbit-stopped', stop);
    socket.on('disconnect', stop);
    socket.emit('orbit', { action: 'sync' }, () => {});
    return () => {
      socket.off('orbit-state', update);
      socket.off('orbit-error', warn);
      socket.off('orbit-stopped', stop);
      socket.off('disconnect', stop);
      stop();
    };
  }, [socket]);
  useEffect(() => {
    if (!audible) stop();
    track?.addEventListener('ended', stop);
    return () => {
      track?.removeEventListener('ended', stop);
      stop();
    };
  }, [track, audible]);

  async function send(action) {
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
      const result = await socket.timeout(28000).emitWithAck('orbit', {action, text});
      if (result.error) throw Error(result.error);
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
  return <aside className="absolute bottom-24 left-3 z-[1000] max-w-[calc(100vw-24px)] text-sm text-white">
    {open && <section className="mb-2 flex max-h-[65dvh] w-[360px] max-w-full flex-col gap-3 overflow-y-auto rounded-2xl border border-white/15 bg-[#111925] p-4 shadow-2xl">
      <header className="flex items-center justify-between"><b>◎ Orbit · Meeting assistant</b>
        <button onClick={()=>show(false)} aria-label="Close Orbit">✕</button></header>
      <p className="text-xs leading-5 text-slate-300">Share notes or opt in to transcribe your microphone. Audio is processed on the Stockholm meeting server and text in the EU. Room members can see the transcript and minutes. FaceTimeOS stores no audio. A private report is saved for seven days when Orbit finishes or everyone leaves. Download before leaving.</p>
      {!meeting && (host ? <button disabled={!socket || busy} className={button} onClick={()=>send('start')}>Start Orbit</button> : <p>The host can start Orbit.</p>)}
      {active && <>
        <p>{meeting.speakers.length ? 'Sharing audio: '+meeting.speakers.join(', ') : 'No microphones shared'}</p>
        {listening ? <button className="rounded-lg bg-red-700 p-2" onClick={stop}>Stop sharing my microphone</button> :
          <button disabled={busy || !audible} className={button} onClick={()=>send('listen')}>{audible?'Allow transcription of my mic · English':'Unmute to share your mic'}</button>}
        <small>Muting stops sharing. Restart after unmuting or after 15 minutes.</small>
      </>}
      {meeting && <div><b>Transcript · UTC · {lines.length}/400</b>
        <div className="mt-1 max-h-32 overflow-auto break-words text-slate-300" aria-live="polite">
          {lines.slice().reverse().map((line,i)=><p key={lines.length-i}>{line}</p>)}
        </div></div>}
      {report && <article className="whitespace-pre-wrap break-words"><b>{meeting.ended?'Meeting minutes':'Live summary'} · {report.source}</b><p>{report.text}</p></article>}
      {meeting?.ended && <p>{report?.saved?'Report saved for seven days.':'Orbit ended. No archive confirmed.'}</p>}
      {chat.map((msg,i)=><article key={i} className="whitespace-pre-wrap break-words rounded-lg bg-white/5 p-2"><b>{msg.question}</b><p>{msg.text}</p><small>{msg.source}</small></article>)}
      {active && <>
        <textarea value={text} maxLength={500} onChange={e=>edit(e.target.value)} placeholder="Ask privately or share a note" className="min-h-16 rounded-lg border border-white/20 bg-black/20 p-2"/>
        <div className="flex flex-wrap gap-2">
          <button className={button} disabled={busy || !text.trim()} onClick={()=>send('ask')}>Ask Orbit</button>
          <button className={button} disabled={busy || !text.trim()} onClick={()=>send('note')}>Share note</button>
          <button className={button} disabled={busy || !lines.length} onClick={()=>send('summary')}>Summarize</button>
          {host && <button className={button} disabled={busy} onClick={()=>send('finish')}>Finish Orbit</button>}
        </div>
      </>}
      {!!lines.length && <button className={button} onClick={download}>Download notes</button>}
      {busy && <p role="status">Working…</p>}
      {error && <p role="alert" className="text-orange-300">{error}</p>}
    </section>}
    <button aria-expanded={open} onClick={()=>show(!open)} className="rounded-full border border-white/20 bg-[#172344] px-4 py-2 shadow-lg">
      ◎ Orbit {listening?'· Sharing mic':active?'· Active':meeting?'· Minutes':''}
    </button>
  </aside>;
}
