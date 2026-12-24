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
    if (!['ask','summary','finish'].includes(action)) return fail('Unavailable action.');
    if (!m.lines.length && !finish) return fail('Add a note or transcribe speech first.');
    if (m.busy || (!finish && Date.now() - (m.last || 0) < 5000)) return fail('Wait a few seconds before asking again.');
    if (finish) {
      m.ended = true;
      for (const close of m.stops) close();
      publish(room);
    }
    if (!m.lines.length) return reply({});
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
