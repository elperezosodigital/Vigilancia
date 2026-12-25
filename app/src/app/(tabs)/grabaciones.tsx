import { router } from 'expo-router';
import { Pressable, SectionList, StyleSheet, Text, View } from 'react-native';

import { OfflineBanner } from '../../lib/connection';
import { useSetup } from '../../lib/setup';
import { colors } from '../../lib/theme';

// Elegir una cámara para ver su grabación con la línea de tiempo.
export default function Grabaciones() {
  const { setup } = useSetup();
  const cams = setup?.cameras.filter((c) => !c.liveOnly) ?? [];
  const inGroup = new Set(setup?.groups.flatMap((g) => g.cameras) ?? []);
  const sections = [
    ...(setup?.groups ?? []).map((g) => ({
      title: g.name,
      data: cams.filter((c) => g.cameras.includes(c.name)),
    })),
    { title: setup?.groups.length ? 'Sin grupo' : 'Cámaras', data: cams.filter((c) => !inGroup.has(c.name)) },
  ].filter((s) => s.data.length);

  return (
    <View style={styles.flex}>
      <OfflineBanner />
      <SectionList
        sections={sections}
        ListHeaderComponent={
          <Pressable style={styles.row} onPress={() => router.push('/grabados')}>
            <Text style={styles.name}>Videos del botón Grabar</Text>
            <Text style={styles.arrow}>›</Text>
          </Pressable>
        }
        keyExtractor={(c, i) => `${c.name}-${i}`}
        renderSectionHeader={({ section }) => <Text style={styles.section}>{section.title}</Text>}
        renderItem={({ item }) => (
          <Pressable
            style={styles.row}
            onPress={() => router.push({ pathname: '/grabacion/[name]', params: { name: item.name } })}
          >
            <Text style={styles.name}>{item.label}</Text>
            <Text style={styles.arrow}>›</Text>
          </Pressable>
        )}
        ListEmptyComponent={<Text style={styles.empty}>Ninguna cámara graba sola.</Text>}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  section: {
    color: colors.muted,
    backgroundColor: colors.bg,
    fontWeight: '800',
    fontSize: 13,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 6,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    backgroundColor: colors.panel,
  },
  name: { flex: 1, color: colors.text, fontSize: 16 },
  arrow: { color: colors.muted, fontSize: 22 },
  empty: { color: colors.muted, textAlign: 'center', marginTop: 40 },
});
