import Ionicons from '@expo/vector-icons/Ionicons';
import { Redirect } from 'expo-router';
import { Tabs } from 'expo-router/tabs';
import { ActivityIndicator, Image, StyleSheet, Text, View, type ColorValue } from 'react-native';

import { useSession } from '../../lib/session';
import { useSetup } from '../../lib/setup';
import { colors, fonts } from '../../lib/theme';
import { useUnread } from '../../lib/unread';
import { useViews } from '../../lib/views';

// Encabezado de la pantalla principal: la mascota y "VIGILANCIA" con la letra del logo.
function BrandTitle() {
  return (
    <View style={styles.brand}>
      <Image source={require('../../../assets/marca/mascota-96.png')} style={styles.mascot} />
      <Text style={styles.brandText}>VIGILANCIA</Text>
    </View>
  );
}

type IconName = React.ComponentProps<typeof Ionicons>['name'];
const icon = (name: IconName) =>
  function TabIcon({ color, size }: { color: ColorValue; size: number }) {
    return <Ionicons name={name} color={color as string} size={size} />;
  };

export default function TabsLayout() {
  const { ready, session } = useSession();
  const { count } = useUnread();
  const { setup } = useSetup();
  const { kiosk } = useViews();

  if (!ready) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }
  if (!session) return <Redirect href="/login" />;

  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: colors.panel },
        headerTintColor: colors.text,
        headerTitleStyle: { fontFamily: fonts.display, fontSize: 18 },
        headerTitleAlign: 'left',
        tabBarStyle: kiosk ? { display: 'none' } : { backgroundColor: colors.panel, borderTopColor: colors.border },
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.muted,
        sceneStyle: { backgroundColor: colors.bg },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{ title: 'Cámaras', headerShown: !kiosk, headerTitle: () => <BrandTitle />, tabBarIcon: icon('videocam') }}
      />
      <Tabs.Screen
        name="revisar"
        options={{
          title: 'Revisar',
          tabBarIcon: icon('notifications'),
          tabBarBadge: count > 0 ? (count > 99 ? '99+' : count) : undefined,
          tabBarBadgeStyle: { backgroundColor: colors.danger, color: '#fff' },
        }}
      />
      <Tabs.Screen name="grabaciones" options={{ title: 'Grabaciones', tabBarIcon: icon('film') }} />
      <Tabs.Screen name="estado" options={{ title: 'Estado', tabBarIcon: icon('pulse') }} />
      <Tabs.Screen
        name="mas"
        options={{ title: setup?.isAdmin === false ? 'Cuenta' : 'Más', tabBarIcon: icon('ellipsis-horizontal-circle') }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  mascot: { width: 30, height: 30, resizeMode: 'contain' },
  brandText: { color: colors.text, fontFamily: fonts.display, fontSize: 17 },
});
