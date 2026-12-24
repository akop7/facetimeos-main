import RoomClient from './RoomClient';

export function generateStaticParams() {
  return [{ roomId: 'live' }, { roomId: 'demo' }];
}

export default function RoomPage() {
  return <RoomClient />;
}
