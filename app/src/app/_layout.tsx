import { useFonts } from 'expo-font';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';

import '../lib/avisos'; // define la tarea de "llegué a casa" antes de que arranque la app

import { ConnectionProvider } from '../lib/connection';
import { LockProvider } from '../lib/lock';
import { SessionProvider } from '../lib/session';
import { SetupProvider } from '../lib/setup';
import { colors, fonts } from '../lib/theme';
import { UnreadProvider } from '../lib/unread';
import { ViewsProvider } from '../lib/views';

SplashScreen.preventAutoHideAsync().catch(() => {});

// Tocar un aviso abre el clip de ese momento (o la bandeja, si es el resumen).
function NotificationTaps() {
  const last = Notifications.useLastNotificationResponse();
  useEffect(() => {
    const data = last?.notification.request.content.data as { reviewId?: string; camera?: string; live?: boolean; summary?: boolean } | undefined;
    if (!data || last?.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    // Sin grabación automática no hay clip: se abre la cámara en vivo.
    if (data.live && data.camera) router.push({ pathname: '/camara/[name]', params: { name: data.camera } });
    else if (data.reviewId) router.push({ pathname: '/evento/[id]', params: { id: data.reviewId } });
    else if (data.summary) router.navigate('/revisar');
    Notifications.clearLastNotificationResponseAsync?.().catch(() => undefined);
  }, [last]);
  return null;
}

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: colors.bg, card: colors.panel, primary: colors.accent, border: colors.border },
};

export default function RootLayout() {
  const [loaded, failed] = useFonts({
    [fonts.display]: require('../../assets/fonts/Perezoso_Display.ttf'),
    [fonts.digital]: require('../../assets/fonts/Perezoso_Digital.ttf'),
  });
  const ready = loaded || !!failed; // si las letras fallan, sigue con las del sistema

  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);

  if (!ready) return null;

  return (
    <SessionProvider>
      <ConnectionProvider>
        <SetupProvider>
          <UnreadProvider>
            <ViewsProvider>
            <ThemeProvider value={theme}>
              <LockProvider>
                <StatusBar style="light" />
                <NotificationTaps />
                <Stack
                  screenOptions={{
                    headerStyle: { backgroundColor: colors.panel },
                    headerTintColor: colors.text,
                    headerTitleStyle: { fontFamily: fonts.display, fontSize: 18 },
                    headerBackTitle: 'Volver',
                    contentStyle: { backgroundColor: colors.bg },
                  }}
                >
                  <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
                  <Stack.Screen name="login" options={{ headerShown: false }} />
                  <Stack.Screen name="camara/[name]" options={{ title: '' }} />
                  <Stack.Screen name="evento/[id]" options={{ title: 'Evento' }} />
                  <Stack.Screen name="grabacion/[name]" options={{ title: 'Grabación' }} />
                  <Stack.Screen name="grabados" options={{ title: 'Videos grabados' }} />
                  <Stack.Screen name="editar" options={{ title: 'Editar' }} />
                  <Stack.Screen name="usuarios" options={{ title: 'Usuarios' }} />
                  <Stack.Screen name="frigate" options={{ title: 'Frigate' }} />
                  <Stack.Screen name="vista" options={{ title: 'Mosaico' }} />
                  <Stack.Screen name="avisos" options={{ title: 'Avisos' }} />
                  <Stack.Screen name="buscar" options={{ title: 'Buscar' }} />
                  <Stack.Screen name="sincro" options={{ title: 'Mismo momento' }} />
                </Stack>
              </LockProvider>
            </ThemeProvider>
            </ViewsProvider>
          </UnreadProvider>
        </SetupProvider>
      </ConnectionProvider>
    </SessionProvider>
  );
}
