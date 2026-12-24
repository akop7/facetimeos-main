import { roomManager } from './room-manager.js';

const meetings = new WeakMap();
let day = '', requests = 0, seconds = 0, streams = 0;
function resetDay() {
  const today = new Date().toISOString().slice(0, 10);
  if (day !== today) { day = today; requests = seconds = 0; }
}

export function attachOrbit(io, socket) {
  let stop, last = 0;
  function current() {
    const { roomId, peerId } = socket.data;
    const room = roomManager.getRoom(roomId);
    return room?.peers.get(peerId)?.socketId === socket.id ? room : null;
  }
  function broadcast(room) {
    const m = meetings.get(room);
    const payload = { lines: m.lines, report: m.report, ended: m.ended, speakers: [...m.speakers.values()] };
    for (const p of room.peers.values()) io.to(p.socketId).emit('orbit-state', payload);
  }
  function append(room, text) {
    const m = meetings.get(room);
    if (!m || m.ended || current() !== room || m.lines.length >= 400) return;
    const stamp = new Date().toISOString().slice(11,19);
    m.lines.push(stamp + ' ' + socket.data.displayName + ': ' + text.slice(0,500));
    broadcast(room);
  }
  socket.on('orbit-stop', () => stop?.());
  function closeIfLast() {
    const room = current();
    const m = room && meetings.get(room);
    if (!m || m.ended || room.peers.size !== 1 || !m.lines.length) return;
    setTimeout(async () => {
      resetDay();
      if (m.ended || room.peers.size || requests >= 100) return;
      m.ended = true;
      requests++;
      try {
        const response = await fetch('http://127.0.0.1:8011/analyze', {
          method:'POST', headers:{'content-type':'application/json'}, signal:AbortSignal.timeout(22000),
          body:JSON.stringify({room:room.id, lines:m.lines, finish:true})
        });
        if (response.ok) m.report = await response.json();
      } catch { console.warn('Orbit auto-report unavailable'); }
    }, 60000).unref();
  }
  socket.on('leave-room', closeIfLast);
  socket.on('disconnect', closeIfLast);
  socket.on('leave-room', () => stop?.());
  socket.on('disconnect', () => stop?.());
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
    let m = meetings.get(room);
    if (action === 'sync') {
      if (m) broadcast(room);
      return reply({active:!!m});
    }
    if (Date.now()-last < 500) return reply({error:'Try again in a moment.'});
    last = Date.now();
    if (action === 'start' && host && !m) {
      m = {lines:[], speakers:new Map(), stops:new Set(), ended:false};
      meetings.set(room,m);
      broadcast(room);
      return reply({});
    }
    const fail = error => reply({error});
    if (!m || m.ended) return fail('Orbit is not active.');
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
        broadcast(room);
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
      broadcast(room);
      reply({});
      audio.onmessage = event => {
        if (stop === finish && typeof event.data === 'string') append(room,event.data);
      };
      audio.onerror = () => {
        if (stop === finish) socket.emit('orbit-error','Transcription unavailable. Share a typed note instead.');
        finish();
      };
      audio.onclose = finish;
      return;
    }
    const finish = action === 'finish';
    if (!['ask','summary','finish'].includes(action) || (finish && !host)) return fail('Unavailable action.');
    if (!m.lines.length && !finish) return fail('Add a note or transcribe speech first.');
    if (m.busy || (!finish && Date.now() - (m.last || 0) < 5000)) return fail('Wait a few seconds before asking again.');
    if (finish) {
      m.ended = true;
      for (const close of m.stops) close();
      broadcast(room);
    }
    if (!m.lines.length) return reply({});
    if (requests >= 100) return fail('Daily AI limit reached. Download the transcript.');
    requests++;
    m.busy = true;
    m.last = Date.now();
    try {
      const response = await fetch('http://127.0.0.1:8011/analyze',{
        method:'POST',headers:{'content-type':'application/json'},signal:AbortSignal.timeout(22000),
        body:JSON.stringify({room:roomId,lines:m.lines,question:action==='ask'?text:'',finish})
      });
      if (!response.ok) throw Error();
      const result = await response.json();
      if (action !== 'ask') { m.report=result; broadcast(room); }
      if (current() === room) reply(result);
    } catch { fail('Analysis unavailable. Download the transcript.'); }
    finally { m.busy=false; }
  });
}
