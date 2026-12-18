import { useFonts } from 'expo-font';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';

import { SessionProvider } from '../lib/session';
import { colors, fonts } from '../lib/theme';

SplashScreen.preventAutoHideAsync().catch(() => {});

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: colors.bg, card: colors.panel, primary: colors.accent, border: colors.border },
};

// Encabezado de la pantalla principal: la mascota y "VIGILANCIA" con la letra del logo.
function BrandTitle() {
  return (
    <View style={styles.brand}>
      <Image source={require('../../assets/marca/mascota-96.png')} style={styles.mascot} />
      <Text style={styles.brandText}>VIGILANCIA</Text>
    </View>
  );
}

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
      <ThemeProvider value={theme}>
        <StatusBar style="light" />
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: colors.panel },
            headerTintColor: colors.text,
            headerTitleStyle: { fontFamily: fonts.display, fontSize: 18 },
            headerTitleAlign: 'left',
            contentStyle: { backgroundColor: colors.bg },
          }}
        >
          <Stack.Screen name="index" options={{ headerTitle: () => <BrandTitle /> }} />
          <Stack.Screen name="login" options={{ headerShown: false }} />
          <Stack.Screen name="camara/[name]" options={{ title: '' }} />
          <Stack.Screen name="editar" options={{ title: 'Editar' }} />
          <Stack.Screen name="grabaciones" options={{ title: 'Grabaciones' }} />
        </Stack>
      </ThemeProvider>
    </SessionProvider>
  );
}

const styles = StyleSheet.create({
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  mascot: { width: 30, height: 30, resizeMode: 'contain' },
  brandText: { color: colors.text, fontFamily: fonts.display, fontSize: 17 },
});
