import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { SessionProvider } from '../lib/session';
import { colors } from '../lib/theme';

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: colors.bg, card: colors.panel, primary: colors.accent },
};

export default function RootLayout() {
  return (
    <SessionProvider>
      <ThemeProvider value={theme}>
        <StatusBar style="light" />
        <Stack screenOptions={{ headerStyle: { backgroundColor: colors.panel }, headerTintColor: colors.text }}>
          <Stack.Screen name="index" options={{ title: 'Vigilancia' }} />
          <Stack.Screen name="login" options={{ title: 'Conectar', headerBackVisible: false }} />
          <Stack.Screen name="camara/[name]" options={{ title: '' }} />
          <Stack.Screen name="editar" options={{ title: 'Editar' }} />
          <Stack.Screen name="grabaciones" options={{ title: 'Grabaciones y alertas' }} />
        </Stack>
      </ThemeProvider>
    </SessionProvider>
  );
}
