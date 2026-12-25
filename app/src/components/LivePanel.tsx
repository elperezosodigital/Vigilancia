import { useIsFocused, router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { EXTERNAL_CAMERAS, openExternalApp, type ExternalCamera } from '../lib/external';
import { type Camera, type Session } from '../lib/frigate';
import { panelHtml } from '../lib/panel';
import { colors } from '../lib/theme';

type Props = { session: Session; cameras: Camera[]; externals: ExternalCamera[]; columns: number };

// Todas las cámaras del grupo en vivo. Al salir de la pantalla o de la app se
// desmonta la página, y con eso se cortan todas las conexiones.
export function LivePanel({ session, cameras, externals, columns }: Props) {
  const focused = useIsFocused();
  const [active, setActive] = useState(AppState.currentState !== 'background');

  useEffect(() => {
    // "inactive" pasa al bajar el centro de control: no hace falta cortar por eso.
    const sub = AppState.addEventListener('change', (s) => setActive((was) => (s === 'inactive' ? was : s === 'active')));
    return () => sub.remove();
  }, []);

  // En el mosaico alcanza con la calidad baja: gasta menos internet y batería.
  const html = useMemo(
    () =>
      panelHtml({
        token: session.token,
        columns,
        cameras: cameras.map((c) => ({
          label: c.label,
          open: c.name,
          stream: c.streams.find((s) => s.label === 'Baja')?.stream ?? c.liveStream,
          backup: c.liveStream,
        })),
        externals: externals.map((e) => ({ id: e.id, label: e.label })),
      }),
    [session.token, columns, cameras, externals],
  );
  const source = useMemo(() => ({ html, baseUrl: `${session.server}/` }), [html, session.server]);

  if (!focused || !active) return <View style={styles.flex} />;
  return (
    <WebView
      key={html}
      style={styles.flex}
      source={source}
      originWhitelist={['*']}
      allowsInlineMediaPlayback
      mediaPlaybackRequiresUserAction={false}
      sharedCookiesEnabled
      thirdPartyCookiesEnabled
      javaScriptEnabled
      onMessage={(e) => {
        try {
          const m = JSON.parse(e.nativeEvent.data) as { type: string; name?: string; id?: string };
          if (m.type === 'open' && m.name) router.push({ pathname: '/camara/[name]', params: { name: m.name } });
          const ext = m.type === 'external' ? EXTERNAL_CAMERAS.find((x) => x.id === m.id) : undefined;
          if (ext) openExternalApp(ext);
        } catch {
          // mensaje que no es nuestro
        }
      }}
    />
  );
}

const styles = StyleSheet.create({ flex: { flex: 1, backgroundColor: colors.bg } });
