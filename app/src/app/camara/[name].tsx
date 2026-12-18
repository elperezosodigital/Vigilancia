import { Redirect, Stack, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { type Camera } from '../../lib/frigate';
import { useSetup } from '../../lib/setup';
import { playerHtml } from '../../lib/player';
import { useSession } from '../../lib/session';
import { colors } from '../../lib/theme';

export default function LiveCamera() {
  const { name } = useLocalSearchParams<{ name: string }>();
  const { session } = useSession();
  const { setup } = useSetup();
  const camera: Camera | null = useMemo(
    () =>
      name
        ? (setup?.cameras.find((c) => c.name === name) ?? { name, label: name, liveStream: name, liveOnly: false, customName: '' })
        : null,
    [setup, name],
  );

  const source = useMemo(
    () =>
      session && camera
        ? { html: playerHtml(camera.liveStream, session.token, camera.liveOnly), baseUrl: `${session.server}/` }
        : null,
    [session, camera],
  );

  if (!session) return <Redirect href="/login" />;

  return (
    <View style={styles.flex}>
      <Stack.Screen options={{ title: camera?.label ?? '' }} />
      {source ? (
        <WebView
          style={styles.flex}
          source={source}
          originWhitelist={['*']}
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction={false}
          sharedCookiesEnabled
          thirdPartyCookiesEnabled
          javaScriptEnabled
          bounces={false}
          scrollEnabled={false}
          allowsFullscreenVideo
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
});
