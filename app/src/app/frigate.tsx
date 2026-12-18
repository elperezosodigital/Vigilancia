import { Redirect } from 'expo-router';
import { StyleSheet } from 'react-native';
import { WebView } from 'react-native-webview';

import { useSession } from '../lib/session';
import { colors } from '../lib/theme';

// Abre la pantalla de revisión de Frigate (alertas, detecciones y línea de tiempo)
// dentro de la app. Si la sesión del navegador interno venció, Frigate pide entrar.
export default function Recordings() {
  const { session } = useSession();
  if (!session) return <Redirect href="/login" />;

  return (
    <WebView
      style={styles.flex}
      source={{ uri: `${session.server}/review` }}
      sharedCookiesEnabled
      thirdPartyCookiesEnabled
      allowsInlineMediaPlayback
      mediaPlaybackRequiresUserAction={false}
      allowsFullscreenVideo
      allowsBackForwardNavigationGestures
      pullToRefreshEnabled
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
});
