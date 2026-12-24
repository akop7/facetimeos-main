// Static hosting serves one room page. Keep the session identifier in the query.
export function roomPath(id, token) {
  const query = new URLSearchParams({ id });
  if (token) query.set('t', token);
  return '/room/live/?' + query;
}

export function validRoomId(id) {
  return /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id || '');
}

export function parseInvite(input) {
  const url = new URL(input.trim(), 'https://localhost/room/');
  const segment = url.pathname.match(/^\/room\/([^/]+)\/?$/)?.[1];
  const id = segment === 'live' ? url.searchParams.get('id') : segment;
  if (!validRoomId(id)) return null;
  return roomPath(id, url.searchParams.get('t'));
}
