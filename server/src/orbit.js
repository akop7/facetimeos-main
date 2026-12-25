import { roomManager } from './room-manager.js';
import { randomUUID } from 'node:crypto';

const meetings = new WeakMap();
let day = '', requests = 0, seconds = 0, streams = 0;
function resetDay() {
  const today = new Date().toISOString().slice(0, 10);
  if (day !== today) { day = today; requests = seconds = 0; }
}

export function attachOrbit(io, socket) {
  let channel = randomUUID(), working = false, nextMemory = 0;
  const forget = () => { channel = randomUUID(); };
  socket.on('orbit-live', async (payload, reply) => {
    if (typeof reply !== 'function') return;
    const room = current(), session = channel;
    const {roomId,peerId} = socket.data;
    const allowed = () => room && current() === room && session === channel &&
      socket.data.peerId === peerId && (roomManager.isHost(roomId,peerId) || access(room).granted.has(peerId));
    if (!allowed()) return reply({error:'Request Orbit access first.'});
    const {action,text,image,memory} = payload || {};
    if (!['voice','vision'].includes(action) || typeof text !== 'string' || !text.trim() ||
        text.length > 1000 || (action === 'vision' && (typeof image !== 'string' || image.length > 1266668)))
      return reply({error:'Check your question or choose a smaller image.'});
    if (working || Date.now()<nextMemory) return reply({error:'Wait a moment and try again.'});
    working = true;
    nextMemory = Date.now()+1200;
    try {
      const response = await fetch('http://127.0.0.1:8011/live',{
        method:'POST', headers:{'content-type':'application/json'}, signal:AbortSignal.timeout(70000),
        body:JSON.stringify({channel,action,text,image:action==='vision'?image:undefined,memory:memory===true})
      });
      if (!response.ok) throw Error();
      const result = await response.json();
      reply(allowed() ? result : {error:'Access ended.'});
    } catch { reply({error:'Live assistant unavailable.'}); }
    finally { working=false; }
  });
  socket.on('orbit-developer', async (payload, reply) => {
    if (typeof reply !== 'function') return;
    const room = current();
    const {roomId, peerId} = socket.data;
    const allowed = () => room && current() === room && socket.data.peerId === peerId &&
      (roomManager.isHost(roomId,peerId) || access(room).granted.has(peerId));
    const fail = error => reply({error});
    if (!allowed()) return fail('Request Orbit access first.');
    const {action, files, question, includeNotes, editor} = payload || {};
    if (!['review','explain','docs','issue','fix','diagram'].includes(action) ||
        !Array.isArray(files) || files.length > 5 || typeof question !== 'string' ||
        question.length > 800 || files.some(f => typeof f?.source !== 'string' ||
          typeof f.path !== 'string' || f.path.length > 220) ||
        files.reduce((n,f)=>n+f.source.length,0)>30000) return fail('Choose up to 5 files and 30,000 characters.');
    if ((editor || action==='fix') && !roomManager.canUseTool(roomId,peerId,'code')) return fail('Code editor access required.');
    if (action==='fix' && (!editor || files.length!==1 || files[0].source.length>6000)) return fail('Choose an editor file under 6,000 characters.');
    resetDay();
    if (requests>=100 || working || Date.now()<nextMemory) return fail('Orbit is busy or has reached its daily limit.');
    requests++;
    nextMemory=Date.now()+5000;
    working=true;
    try {
      const notes=includeNotes ? (privateState(room)?.lines || []).slice(-20) : [];
      const response=await fetch('http://127.0.0.1:8011/developer',{
        method:'POST',headers:{'content-type':'application/json'},signal:AbortSignal.timeout(90000),
        body:JSON.stringify({action,question,notes,files:files.map(({source,path})=>({source,path}))})
      });
      if (!response.ok) throw Error();
      const preview=await response.json();
      if (allowed()) reply(preview);
      else fail('Orbit access ended.');
    } catch { fail('Developer service unavailable.'); }
    finally { working=false; }
  });
  socket.on('orbit-memory', async (payload, reply) => {
    if (typeof reply !== 'function') return;
    const room = current();
    const { peerId, roomId } = socket.data;
    const allowed = () => room && current() === room && socket.data.peerId === peerId &&
      (roomManager.isHost(roomId, peerId) || access(room).granted.has(peerId));
    const fail = error => reply({ error });
    if (!allowed()) return fail('Orbit access required.');
    const action = payload?.action;
    if (action === 'lock') { forget(); return reply({locked:true}); }
    if (!['register','login','verify','list','save','search','delete'].includes(action))
      return fail('Unknown memory action.');
    if (working) return fail('Wait for the current request to finish.');
    if (!['verify','list'].includes(action)) {
      if (Date.now() < nextMemory) return fail('Try again in a moment.');
      nextMemory = Date.now()+750;
    }
    if (action === 'register' || action === 'login') forget();
    const body = { action, channel };
    if (action === 'register') body.name = String(payload.name || '').slice(0,48);
    if (action === 'verify') {
      if (JSON.stringify(payload.credential || {}).length > 32000) return fail('Invalid credential.');
      body.credential = payload.credential;
    }
    if (action === 'delete') body.id = String(payload.id);
    if (action === 'search') {
      body.query = String(payload.query || '').trim().slice(0,500);
      if (!body.query) return fail('Enter a question.');
    }
    if (action === 'save') {
      body.title = String(payload.title || '').slice(0,100);
      body.kind = payload.kind;
      if (body.kind === 'meeting') body.lines = privateState(room)?.lines || [];
      else if (['text','pdf'].includes(body.kind) && typeof payload.data === 'string' &&
        payload.data.length <= (body.kind === 'pdf' ? 1398104 : 30000)) body.data = payload.data;
      else return fail('Use a PDF up to 1 MB or a shorter text file.');
    }
    working = true;
    try {
      const response = await fetch('http://127.0.0.1:8011/memory', {
        method:'POST',headers:{'content-type':'application/json'},
        body:JSON.stringify(body),signal:AbortSignal.timeout(110000)
      });
      if (!response.ok) throw Error();
      const data = await response.json();
      if (allowed() && body.channel === channel) reply(data);
      else fail('Memory locked.');
    } catch { fail('Memory unavailable. Reopen your workspace.'); }
    finally { working = false; }
  });
  socket.data.lockMemory = forget;
  let stop, last = 0;
  function current() {
    const { roomId, peerId } = socket.data;
    const room = roomManager.getRoom(roomId);
    return room?.peers.get(peerId)?.socketId === socket.id ? room : null;
  }
  function access(room) {
    if (!meetings.has(room)) meetings.set(room, {granted:new Set(), pending:new Set(), sessions:new Map()});
    return meetings.get(room);
  }
  function privateState(room) {
    return access(room).sessions.get(socket.data.peerId);
  }
  function permissions(room) {
    const a = access(room);
    for (const p of room.peers.values()) {
      const host = roomManager.isHost(room.id,p.peerId);
      io.to(p.socketId).emit('orbit-access',{
        allowed:host || a.granted.has(p.peerId), requested:a.pending.has(p.peerId),
        ...(host ? {granted:[...a.granted], pending:[...a.pending]} : {})
      });
    }
  }
  function publish(room) {
    if (current() !== room) return;
    const m = privateState(room);
    if (m) socket.emit('orbit-state',{lines:m.lines, report:m.report, ended:m.ended, speakers:[...m.speakers.values()]});
  }
  function append(room, text) {
    const m = privateState(room);
    if (!m || m.ended || current() !== room || m.lines.length >= 400) return;
    const stamp = new Date().toISOString().slice(11,19);
    m.lines.push(stamp + ' ' + socket.data.displayName + ': ' + text.slice(0,500));
    publish(room);
  }
  socket.on('orbit-stop', () => stop?.());
  function release() {
    forget();
    stop?.();
    const room = current();
    if (!room) return;
    const a = access(room);
    const id = socket.data.peerId;
    a.pending.delete(id);
    if (room.peers.size === 1) meetings.delete(room);
    else {
      permissions(room);
      setTimeout(() => {
        if (!room.peers.has(id)) {
          a.sessions.delete(id);
          a.granted.delete(id);
        }
      },60000).unref();
    }
  }
  socket.on('leave-room',release);
  socket.on('disconnect',release);
  socket.on('orbit-pcm', data => {
    if (Buffer.isBuffer(data)) stop?.write(data);
  });
  socket.on('orbit', async (input, reply) => {
    if (typeof reply !== 'function') return;
    const room = current();
    if (!room) return reply({error:'Join the meeting first.'});
    const {roomId, peerId} = socket.data;
    const host = roomManager.isHost(roomId, peerId);
    const action = input?.action;
    const text = typeof input?.text === 'string' ? input.text.trim().slice(0,500) : '';
    const a = access(room);
    const fail = error => reply({error});
    const allowed = () => roomManager.isHost(roomId,peerId) || a.granted.has(peerId);
    let m = privateState(room);
    if (action === 'sync') {
      permissions(room);
      if (allowed()) publish(room);
      return reply({privateOrbit:true});
    }
    if (action === 'request') {
      if (!allowed() && !a.pending.has(peerId)) {
        a.pending.add(peerId);
        permissions(room);
      }
      return reply({});
    }
    if (action === 'grant' || action === 'revoke') {
      const target = input.target;
      if (!host || !room.peers.has(target) || target === peerId) return fail('Only the host can manage access.');
      a.pending.delete(target);
      if (action === 'grant') a.granted.add(target);
      else {
        a.granted.delete(target);
        io.sockets.sockets.get(room.peers.get(target).socketId)?.data.lockMemory?.();
        const old = a.sessions.get(target);
        a.sessions.delete(target);
        old?.stops.forEach(close => close());
      }
      permissions(room);
      return reply({});
    }
    if (!allowed()) return fail('Request Orbit access in People.');
    if (!m || (action === 'start' && m.ended)) {
      m = {lines:[], speakers:new Map(), stops:new Set(), ended:false};
      a.sessions.set(peerId,m);
    }
    if (action === 'start') { publish(room); return reply({}); }
    if (m.ended) return fail('Start a new private session.');
    if (Date.now()-last < 300) return fail('Try again in a moment.');
    last = Date.now();
    resetDay();
    if (action === 'note' && text && m.lines.length < 400) {
      append(room,text);
      return reply({});
    }
    if (action === 'listen') {
      if (stop || streams >= 4 || seconds >= 3600 || m.lines.length >= 400) return fail('Transcription limit reached. Share a typed note.');
      const audio = new WebSocket('ws://127.0.0.1:8011/speech');
      let bytes = 0;
      const started = Date.now();
      seconds += 15;
      streams++;
      m.speakers.set(peerId,socket.data.displayName);
      const finish = () => {
        if (stop !== finish) return;
        clearInterval(timer);
        stop = null;
        streams--;
        audio.close();
        m.stops.delete(finish);
        m.speakers.delete(peerId);
        publish(room);
        socket.emit('orbit-stopped');
      };
      const timer = setInterval(() => {
        resetDay();
        seconds++;
        if (seconds >= 3600 || Date.now()-started >= 900000 || current() !== room || m.lines.length >= 400) finish();
      },1000);
      finish.write = data => {
        bytes += data.length;
        if (current() !== room || data.length > 8192 || bytes > 32000 + (Date.now()-started)*33 || audio.bufferedAmount > 64000) return finish();
        if (audio.readyState === WebSocket.OPEN) audio.send(data);
      };
      stop = finish;
      m.stops.add(finish);
      publish(room);
      reply({});
      audio.onmessage = event => {
        if (stop === finish && typeof event.data === 'string' && current() === room && allowed()) {
          append(room,event.data);
          socket.emit('orbit-utterance',event.data);
        }
      };
      audio.onerror = () => {
        if (stop === finish) socket.emit('orbit-error','Transcription unavailable. Share a typed note instead.');
        finish();
      };
      audio.onclose = finish;
      return;
    }
    const finish = action === 'finish';
    if (!['ask','summary','finish'].includes(action)) return fail('Unavailable action.');
    if (!m.lines.length && action === 'summary') return fail('Add a note or transcribe speech first.');
    if (m.busy || (!finish && Date.now() - (m.last || 0) < 5000)) return fail('Wait a few seconds before asking again.');
    if (finish) {
      m.ended = true;
      for (const close of m.stops) close();
      publish(room);
    }
    if (!m.lines.length && finish) return reply({});
    if (requests >= 100) return fail('Daily AI limit reached. Download the transcript.');
    requests++;
    m.busy = true;
    m.last = Date.now();
    try {
      const response = await fetch('http://127.0.0.1:8011/analyze',{
        method:'POST',headers:{'content-type':'application/json'},signal:AbortSignal.timeout(22000),
        body:JSON.stringify({room:roomId,lines:m.lines,question:action==='ask'?text:'',finish:false})
      });
      if (!response.ok) throw Error();
      const result = await response.json();
      if (action !== 'ask') { m.report=result; publish(room); }
      if (current() === room && allowed() && privateState(room) === m) reply(result);
      else fail('Access ended.');
    } catch { fail('Analysis unavailable. Download the transcript.'); }
    finally { m.busy=false; }
  });
}
