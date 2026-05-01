import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useThemeStore } from '../../theme';

export default function VideoPlayerScreen({ navigation, route }: any) {
  const { C } = useThemeStore();
  const s = getStyles(C);
  const material = route?.params?.material;

  return (
    <View style={s.root}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <MaterialIcons name="arrow-back" size={24} color={C.t1} />
        </TouchableOpacity>
        <Text style={s.headerTitle} numberOfLines={1}>{material?.title || 'Video Player'}</Text>
        <View style={{ width: 24 }} />
      </View>

      <View style={s.playerArea}>
        <View style={s.placeholder}>
          <MaterialIcons name="play-circle-outline" size={64} color={C.primary} />
          <Text style={s.placeholderTitle}>{material?.title || 'Video'}</Text>
          <Text style={s.placeholderSub}>Video playback requires the expo-av package</Text>
          {material?.file_url && (
            <View style={s.urlCard}>
              <Text style={s.urlLabel}>Source URL</Text>
              <Text style={s.urlValue} numberOfLines={2}>{material.file_url}</Text>
            </View>
          )}
        </View>
      </View>

      <View style={s.infoSection}>
        <Text style={s.infoTitle}>{material?.title || 'Untitled'}</Text>
        {material?.description && <Text style={s.infoDesc}>{material.description}</Text>}
        <View style={s.metaRow}>
          <MaterialIcons name="category" size={16} color={C.tMuted} />
          <Text style={s.metaTxt}>{material?.topic || 'General'}</Text>
        </View>
        {material?.file_size && (
          <View style={s.metaRow}>
            <MaterialIcons name="storage" size={16} color={C.tMuted} />
            <Text style={s.metaTxt}>{(material.file_size / 1024 / 1024).toFixed(1)} MB</Text>
          </View>
        )}
      </View>
    </View>
  );
}

const getStyles = (C: any) => StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 56, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: C.border },
  headerTitle: { fontSize: 16, fontWeight: '700', color: C.t1, flex: 1, textAlign: 'center', marginHorizontal: 8 },
  playerArea: { aspectRatio: 16 / 9, backgroundColor: '#000', justifyContent: 'center', alignItems: 'center' },
  placeholder: { alignItems: 'center', gap: 12, padding: 20 },
  placeholderTitle: { color: C.white, fontSize: 16, fontWeight: '700' },
  placeholderSub: { color: '#888', fontSize: 12, textAlign: 'center' },
  urlCard: { backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 8, padding: 12, marginTop: 8 },
  urlLabel: { color: '#888', fontSize: 10, marginBottom: 4 },
  urlValue: { color: '#ddd', fontSize: 12 },
  infoSection: { padding: 16, gap: 8 },
  infoTitle: { fontSize: 18, fontWeight: '700', color: C.t1 },
  infoDesc: { fontSize: 14, color: C.tMuted, lineHeight: 20 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  metaTxt: { fontSize: 13, color: C.tMuted },
});
