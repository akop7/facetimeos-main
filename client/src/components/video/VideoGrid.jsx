'use client';

import React, { useMemo, useEffect, useState } from 'react';
import VideoTile from './VideoTile';

export default function VideoGrid({
  localStream,
  remoteStreams = new Map(),
  peers = new Map(),
  localName = 'You',
  localRole = 'editor',
  localMuted = false,
  localCameraOff = false,
  localScreenSharing = false,
  localHandRaised = false,
  speakingIds,
  pinnedId = null,
  onTogglePin,
}) {
  const tiles = useMemo(() => {
    const list = [];

    // Always present, stream or not: somebody who joined receive-only still
    // belongs in the room, and seeing their own placeholder is how they know the
    // camera is the problem rather than the call.
    list.push({
      id: 'local',
      stream: localStream || null,
      displayName: localName,
      isLocal: true,
      isMuted: localMuted || !localStream,
      isCameraOff: (localCameraOff || !localStream) && !localScreenSharing,
      isScreenShare: localScreenSharing,
      handRaised: localHandRaised,
      role: localRole,
      quality: 'good',
    });

    for (const [id, peer] of peers) {
      const stream = remoteStreams.get(id) || null;
      const media = peer?.media || {};
      /**
       * Three sources, in order of how much they can be trusted:
       *  - `videoLive` is the transport telling us whether that track is
       *    currently carrying frames. It cannot be wrong and cannot go missing.
       *  - `media.video` is what the peer says about itself, which arrives as a
       *    presence frame and may not have arrived yet.
       *  - the presence of a stream at all.
       * A tile only claims a camera is on when nothing contradicts it.
       */
      const trackLive = peer?.videoLive;
      const hasVideo =
        Boolean(stream) &&
        Boolean(stream.getVideoTracks?.().length) &&
        (media.video !== false || media.screen) &&
        trackLive !== false;
      list.push({
        id,
        stream,
        displayName: peer?.displayName || 'Participant',
        isLocal: false,
        // `media` is what the peer says about itself; `mutedByHost` is what the
        // server says. Either one showing means the microphone is not live.
        isMuted: media.audio === false || Boolean(peer?.mutedByHost) || !stream,
        isCameraOff: !hasVideo && !media.screen,
        isScreenShare: Boolean(media.screen) && hasVideo,
        mutedByHost: Boolean(peer?.mutedByHost),
        handRaised: Boolean(peer?.handRaised),
        role: peer?.role || 'editor',
        quality: peer?.quality || 'good',
        connectionState: peer?.connectionState,
      });
    }

    return list;
  }, [
    localStream,
    remoteStreams,
    peers,
    localName,
    localRole,
    localMuted,
    localCameraOff,
    localScreenSharing,
    localHandRaised,
  ]);

  // Keep every media element mounted while moving the spotlight.
  const [speaker, setSpeaker] = useState(null);
  const speaking = tiles.filter(t => speakingIds?.has(t.id) && !t.isMuted);
  const candidate = speaking.find(t => t.id === speaker)?.id || speaking[0]?.id;
  useEffect(() => {
    if (!candidate || candidate === speaker) return;
    const timer = setTimeout(() => setSpeaker(candidate), 380);
    return () => clearTimeout(timer);
  }, [candidate, speaker]);
  const focused = tiles.find(t => t.isScreenShare)
    || tiles.find(t => t.id === pinnedId)
    || tiles.find(t => t.id === speaker && !t.isMuted && (!t.isCameraOff || candidate === speaker))
    || tiles.find(t => !t.isLocal && !t.isCameraOff)
    || tiles.find(t => !t.isCameraOff)
    || tiles[1] || tiles[0];

  const renderTile = (tile) => (
    <VideoTile
      {...tile}
      isSpeaking={speakingIds?.has(tile.id) ?? false}
      isPinned={tile.id === pinnedId}
      onTogglePin={onTogglePin ? () => onTogglePin(tile.id === pinnedId ? null : tile.id) : undefined}
    />
  );

  return (
    <div className={'stage ' + (tiles.length === 1 ? 'solo' : tiles.length === 2 && !focused.isScreenShare ? 'duo' : 'rail')}>
      {tiles.map(tile => (
        <div key={tile.id} className={tile.id === focused.id ? 'stage-main' : 'stage-thumb'}>
          {renderTile(tile)}
        </div>
      ))}
    </div>
  );
}
