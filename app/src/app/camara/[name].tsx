import { Redirect, Stack, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { RecordButton } from '../../components/RecordButton';
import { type Camera } from '../../lib/frigate';
import { playerHtml } from '../../lib/player';
import { getPref, setPref } from '../../lib/prefs';
import { useSession } from '../../lib/session';
import { useSetup } from '../../lib/setup';
import { colors } from '../../lib/theme';

// Video en vivo: zoom con dos dedos, calidad alta o baja (si la cámara tiene las dos)
// y ventana flotante donde el teléfono la permite.
export default function LiveCamera() {
  const { name } = useLocalSearchParams<{ name: string }>();
  const { session } = useSession();
  const { setup } = useSetup();
  const [quality, setQuality] = useState<string | null>(null);

  const camera: Camera | null = useMemo(
    () =>
      name
        ? (setup?.cameras.find((c) => c.name === name) ?? {
            name,
            label: name,
            liveStream: name,
            streams: [],
            liveOnly: false,
            customName: '',
          })
        : null,
    [setup, name],
  );

  // La calidad elegida se recuerda por cámara.
  useEffect(() => {
    if (name) getPref<string | null>(`quality.${name}`, null).then(setQuality);
  }, [name]);

  const stream = camera?.streams.find((s) => s.label === quality)?.stream ?? camera?.liveStream;

  const source = useMemo(
    () =>
      session && camera && stream
        ? { html: playerHtml(stream, session.token, camera.liveOnly), baseUrl: `${session.server}/` }
        : null,
    [session, camera, stream],
  );

  if (!session) return <Redirect href="/login" />;
  const current = camera?.streams.find((s) => s.stream === stream)?.label;

  return (
    <View style={styles.flex}>
      <Stack.Screen options={{ title: camera?.label ?? '' }} />
      {source ? (
        <WebView
          key={stream}
          style={styles.flex}
          source={source}
          originWhitelist={['*']}
          allowsInlineMediaPlayback
          allowsPictureInPictureMediaPlayback
          mediaPlaybackRequiresUserAction={false}
          sharedCookiesEnabled
          thirdPartyCookiesEnabled
          javaScriptEnabled
          bounces={false}
          scrollEnabled={false}
          allowsFullscreenVideo
        />
      ) : null}
      <View style={styles.bar}>
        {camera && camera.streams.length > 1
          ? camera.streams.map((s) => (
              <Pressable
                key={s.label}
                onPress={() => {
                  setQuality(s.label);
                  if (name) setPref(`quality.${name}`, s.label);
                }}
                style={[styles.chip, current === s.label && styles.chipOn]}
              >
                <Text style={[styles.chipText, current === s.label && styles.chipTextOn]}>{s.label}</Text>
              </Pressable>
            ))
          : null}
        <View style={styles.flex} />
        {camera && setup?.isAdmin ? <RecordButton session={session} camera={camera.name} /> : null}
        {camera && !camera.liveOnly ? (
          <Pressable
            onPress={() => router.push({ pathname: '/grabacion/[name]', params: { name: camera.name } })}
            hitSlop={8}
          >
            <Text style={styles.link}>Grabación ›</Text>
          </Pressable>
        ) : null}
      </View>
      <Text style={styles.hint}>Dos dedos para acercar · doble toque para volver</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingTop: 10 },
  chip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: colors.border },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { color: colors.text, fontWeight: '700' },
  chipTextOn: { color: colors.onAccent },
  link: { color: colors.accent, fontWeight: '700', fontSize: 15 },
  hint: { color: colors.muted, fontSize: 12, textAlign: 'center', paddingVertical: 10 },
});
