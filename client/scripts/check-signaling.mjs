const origin = process.env.NEXT_PUBLIC_SIGNALING_URL;
if (!origin || !origin.startsWith('https://') || new URL(origin).origin !== origin) {
  throw new Error('Set NEXT_PUBLIC_SIGNALING_URL to the HTTPS signaling origin without a trailing slash.');
}
const response = await fetch(origin + '/rtc/health', { signal: AbortSignal.timeout(10000) });
if (!response.ok || !(response.headers.get('content-type') || '').includes('application/json') ||
    (await response.json()).status !== 'ok') {
  throw new Error('The signaling server must return healthy JSON from /rtc/health.');
}
