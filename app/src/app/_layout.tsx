import { useFonts } from 'expo-font';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { ConnectionProvider } from '../lib/connection';
import { LockProvider } from '../lib/lock';
import { SessionProvider } from '../lib/session';
import { SetupProvider } from '../lib/setup';
import { colors, fonts } from '../lib/theme';
import { UnreadProvider } from '../lib/unread';

SplashScreen.preventAutoHideAsync().catch(() => {});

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
            <ThemeProvider value={theme}>
              <LockProvider>
                <StatusBar style="light" />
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
                  <Stack.Screen name="editar" options={{ title: 'Editar' }} />
                  <Stack.Screen name="usuarios" options={{ title: 'Usuarios' }} />
                  <Stack.Screen name="frigate" options={{ title: 'Frigate' }} />
                </Stack>
              </LockProvider>
            </ThemeProvider>
          </UnreadProvider>
        </SetupProvider>
      </ConnectionProvider>
    </SessionProvider>
  );
}
