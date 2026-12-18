import { useEvent } from 'expo';
import { VideoView, useVideoPlayer, type VideoSource } from 'expo-video';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors } from '../lib/theme';

// Reproductor de grabaciones y clips: ±10 segundos, pausa y velocidad.
const SPEEDS = [0.5, 1, 2, 4];

type Props = {
  source: VideoSource;
  startAt?: number; // segundos desde el principio
  onTime?: (seconds: number) => void;
  seekTo?: { at: number; n: number } | null; // pedido de salto desde afuera (n cambia en cada pedido)
};

export function VideoPanel({ source, startAt, onTime, seekTo }: Props) {
  const [speed, setSpeed] = useState(1);
  const player = useVideoPlayer(source, (p) => {
    p.timeUpdateEventInterval = 0.5;
    p.play();
  });
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
  const { status } = useEvent(player, 'statusChange', { status: player.status });
  const time = useEvent(player, 'timeUpdate', {
    currentTime: 0,
    currentLiveTimestamp: null,
    currentOffsetFromLive: null,
    bufferedPosition: 0,
  });

  useEffect(() => {
    if (status === 'readyToPlay' && startAt && startAt > 0) player.currentTime = startAt;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status === 'readyToPlay', startAt]);

  useEffect(() => {
    if (seekTo) player.currentTime = Math.max(0, seekTo.at);
  }, [seekTo, player]);

  useEffect(() => {
    onTime?.(time.currentTime);
  }, [time.currentTime, onTime]);

  const changeSpeed = () => {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    player.playbackRate = next;
    setSpeed(next);
  };

  return (
    <View>
      <View style={styles.video}>
        <VideoView
          player={player}
          style={StyleSheet.absoluteFill}
          nativeControls
          contentFit="contain"
          fullscreenOptions={{ enable: true }}
          allowsPictureInPicture
        />
        {status === 'error' ? (
          <View style={[StyleSheet.absoluteFill, styles.overlay]}>
            <Text style={styles.overlayText}>No hay video para este momento.</Text>
          </View>
        ) : null}
      </View>
      <View style={styles.controls}>
        <Btn label="−10 s" onPress={() => player.seekBy(-10)} />
        <Btn label={isPlaying ? 'Pausa' : 'Seguir'} onPress={() => (isPlaying ? player.pause() : player.play())} strong />
        <Btn label="+10 s" onPress={() => player.seekBy(10)} />
        <Btn label={`${speed}×`} onPress={changeSpeed} />
      </View>
    </View>
  );
}

function Btn(props: { label: string; onPress: () => void; strong?: boolean }) {
  return (
    <Pressable onPress={props.onPress} style={[styles.btn, props.strong && styles.btnStrong]} hitSlop={4}>
      <Text style={[styles.btnText, props.strong && styles.btnTextStrong]}>{props.label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  video: { width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000' },
  overlay: { alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.6)' },
  overlayText: { color: colors.text },
  controls: { flexDirection: 'row', justifyContent: 'center', gap: 10, paddingVertical: 10 },
  btn: {
    minWidth: 64,
    alignItems: 'center',
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.border,
  },
  btnStrong: { backgroundColor: colors.accent, borderColor: colors.accent },
  btnText: { color: colors.text, fontWeight: '700' },
  btnTextStrong: { color: colors.onAccent },
});
