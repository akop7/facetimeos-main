'use client';

import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { drawStroke } from './widgets/Whiteboard';

const button = 'rounded-lg bg-white/10 px-3 py-2 hover:bg-white/20 disabled:opacity-40';

async function snapshot(board, signal) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (board) {
    const strokes = board.toArray();
    if (!strokes.length) throw Error('Draw something on the whiteboard first.');
    canvas.width = 1200;
    canvas.height = 750;
    for (const stroke of strokes) drawStroke(ctx, stroke, canvas.width, canvas.height);
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  } else {
    const stream = await navigator.mediaDevices.getDisplayMedia({video:true, audio:false});
    const release = () => stream.getTracks().forEach(track => track.stop());
    signal.addEventListener('abort', release, {once:true});
    const video = document.createElement('video');
    try {
      signal.throwIfAborted();
      video.muted = true;
      video.srcObject = stream;
      await video.play();
      const scale = Math.min(1, 1280/video.videoWidth, 900/video.videoHeight);
      canvas.width = Math.round(video.videoWidth*scale);
      canvas.height = Math.round(video.videoHeight*scale);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    } finally {
      release();
      signal.removeEventListener('abort', release);
      video.srcObject = null;
    }
  }
  return canvas.toDataURL('image/jpeg', .84);
}

export default function OrbitLive({socket, board, listening, history, record}) {
  const [wake, enable] = useState(false);
  const [status, show] = useState('');
  const [error, warn] = useState('');
  const [preview, setPreview] = useState('');
  const [question, edit] = useState('');
  const [memory, include] = useState(false);
  const pending = useRef(null);
  const audio = useRef(null);
  const until = useRef(0);

  function stop() {
    pending.current?.abort();
    pending.current = null;
    until.current = 0;
    audio.current?.pause();
    audio.current = null;
    show('');
  }

  async function run(label, task) {
    stop();
    warn('');
    const controller = new AbortController();
    pending.current = controller;
    show(label);
    try {
      await task(controller.signal);
    } catch (err) {
      if (!controller.signal.aborted) warn(err.message);
    } finally {
      if (!controller.signal.aborted) stop();
    }
  }

  async function request(signal, payload) {
    if (!socket?.connected) throw Error('Reconnect to the meeting first.');
    const result = await socket.timeout(75000).emitWithAck('orbit-live', payload);
    signal.throwIfAborted();
    if (result.error) throw Error(result.error);
    return result;
  }

  async function speak(signal, text) {
    show('Preparing voice…');
    const result = await request(signal, {action:'voice', text:text.slice(0,1000)});
    const player = new Audio('data:audio/mpeg;base64,' + result.audio);
    audio.current = player;
    show('Speaking');
    await new Promise((resolve, reject) => {
      player.onended = resolve;
      player.onerror = () => reject(Error('Playback failed.'));
      signal.addEventListener('abort', resolve, {once:true});
      player.play().catch(() => reject(Error('Allow audio playback in your browser and try again.')));
    });
  }

  const heard = useEffectEvent(raw => {
    if (!wake || !listening) return;
    const prefix = /^hey (?:orbit|or bit)\b\s*/i;
    if (!prefix.test(raw) && Date.now() > until.current) return;
    stop();
    const prompt = raw.replace(prefix,'').trim();
    if (/^(stop|cancel|quiet)$/i.test(prompt)) return;
    if (!prompt) {
      until.current = Date.now()+10000;
      show('Listening for your question…');
      setTimeout(() => {
        if (until.current && Date.now() >= until.current) stop();
      },10050);
      return;
    }
    run('Thinking…', async signal => {
      const result = await socket.timeout(28000).emitWithAck('orbit',{action:'ask',text:prompt});
      signal.throwIfAborted();
      if (result.error) throw Error(result.error);
      record({question:prompt,...result});
      await speak(signal, result.text);
    });
  });

  useEffect(() => {
    if (!socket) return;
    const onSpeech = text => heard(text);
    socket.on('orbit-utterance', onSpeech);
    socket.on('disconnect',stop);
    return () => {
      socket.off('orbit-utterance', onSpeech);
      socket.off('disconnect',stop);
      stop();
    };
  }, [socket]);
  useEffect(() => {
    if (!listening) { enable(false); stop(); }
  }, [listening]);

  function capture(source) {
    run('Capturing…', async signal => {
      const jpeg = await snapshot(source, signal);
      signal.throwIfAborted();
      setPreview(jpeg);
    });
  }

  function analyze() {
    run('Reading image…', async signal => {
      const result = await request(signal, {action:'vision', image:preview.split(',')[1], text:question, memory});
      record({question,...result});
      setPreview('');
      edit('');
      include(false);
    });
  }

  return <div className="space-y-3">
    <section className="space-y-2 rounded-xl border border-cyan-200/20 bg-cyan-300/5 p-3">
      <b className="text-cyan-100">Voice &amp; vision</b>
      <p className="text-xs leading-5 text-slate-300">Polly reads up to 1,000 characters in Ireland. Wear headphones so others can’t hear replies through your mic.</p>
      {listening && <label className="flex items-center gap-2">
        <input type="checkbox" checked={wake} onChange={e=>{stop(); enable(e.target.checked);}}/>
        “Hey Orbit” · Ask aloud or say “Hey Orbit stop”
      </label>}
      <div className="flex flex-wrap gap-2">
        {navigator.mediaDevices?.getDisplayMedia && <button disabled={!!status} className={button} onClick={()=>capture(null)}>Screen snapshot</button>}
        <button disabled={!board || !!status} className={button} onClick={()=>capture(board)}>Whiteboard</button>
      </div>
      {preview && <>
        <img alt="Review before sending" src={preview} className="w-full rounded-lg"/>
        <p className="text-xs">Check for sensitive details. Only this frame and question go to Nova Lite in the EU unless you include Memory.</p>
        <textarea className="w-full rounded-lg bg-black/30 p-2" placeholder="What should I check in this image?" maxLength={500} value={question} onChange={e=>edit(e.target.value)}/>
        <label className="block"><input type="checkbox" checked={memory} onChange={e=>include(e.target.checked)}/> Search my unlocked Memory too</label>
        <button className={button} disabled={!!status || !question.trim()} onClick={analyze}>Send image</button>
        <button className={button} onClick={()=>{stop();setPreview('');include(false);}}>Discard</button>
      </>}
      {error && <p role="alert" className="text-orange-200">{error}</p>}
    </section>
    {history.map((msg,i)=><article key={i} className="space-y-2 whitespace-pre-wrap break-words rounded-lg bg-white/5 p-3">
      <b>{msg.question}</b><p>{msg.text}</p>
      {!!msg.hits?.length && <details><summary>Memory sources</summary>{msg.hits.map((hit,j)=><p key={j}>[{j+1}] {hit.title} · {hit.text}</p>)}</details>}
      <div className="flex items-center justify-between"><small>{msg.source}</small>
        <button className={button} disabled={!!status} onClick={()=>run('Preparing…',signal=>speak(signal,msg.text))}>Read aloud</button>
      </div>
    </article>)}
    {status && <div role="status" className="sticky bottom-0 flex items-center justify-between rounded-lg bg-slate-900 p-2">{status}<button className={button} onClick={stop}>Stop</button></div>}
  </div>;
}
