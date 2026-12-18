import { Text, VStack } from '@expo/ui/swift-ui';
import { containerBackground, font, foregroundStyle, lineLimit, padding, widgetURL } from '@expo/ui/swift-ui/modifiers';
import { createWidget } from 'expo-widgets';

// Widget de iPhone y iPad (punto 16): la última alerta y cuántas faltan ver.
// Lo actualiza la app cuando la abrís o cuando llega un aviso con la app abierta;
// no se refresca solo cada minuto (Apple limita los widgets).
export type UltimaAlertaProps = { title: string; when: string; pending: number };

export const UltimaAlerta = createWidget<UltimaAlertaProps>(
  'UltimaAlerta',
  (p) => {
    'widget';
    return (
      <VStack
        alignment="leading"
        spacing={4}
        modifiers={[containerBackground('#013A30', 'widget'), padding({ all: 4 }), widgetURL('vigilancia://revisar')]}
      >
        <Text modifiers={[font({ size: 12, weight: 'bold' }), foregroundStyle('#5EE08A')]}>VIGILANCIA</Text>
        <Text modifiers={[font({ size: 15, weight: 'semibold' }), foregroundStyle('#F7F4EC'), lineLimit(2)]}>{p.title}</Text>
        <Text modifiers={[font({ size: 12 }), foregroundStyle('#A7C2B5')]}>{p.when}</Text>
        <Text modifiers={[font({ size: 12, weight: 'bold' }), foregroundStyle(p.pending > 0 ? '#FF6B6B' : '#A7C2B5')]}>
          {p.pending > 0 ? `${p.pending} sin ver` : 'Todo visto'}
        </Text>
      </VStack>
    );
  },
  { title: 'Sin alertas todavía', when: 'Abrí la app para actualizar', pending: 0 },
);
