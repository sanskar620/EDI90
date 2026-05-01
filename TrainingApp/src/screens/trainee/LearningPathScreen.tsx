import React, { useEffect } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useThemeStore } from '../../theme';
import { useMaterialsStore } from '../../stores/materialsStore';

export default function LearningPathScreen({ navigation, route }: any) {
  const { C } = useThemeStore();
  const s = getStyles(C);
  const session = route?.params?.session;
  const { materials, isLoading, fetchMaterialsByTopic } = useMaterialsStore();

  useEffect(() => {
    if (session?.topic) fetchMaterialsByTopic(session.topic);
  }, [session?.topic]);

  const getIconForType = (type: string): any => {
    switch (type?.toUpperCase()) { case 'PDF': return 'picture-as-pdf'; case 'VIDEO': return 'play-circle-outline'; case 'PPT': return 'slideshow'; case 'IMAGE': return 'image'; default: return 'description'; }
  };

  const getColorForType = (type: string): string => {
    switch (type?.toUpperCase()) { case 'PDF': return '#ef4444'; case 'VIDEO': return '#3b82f6'; case 'PPT': return '#f59e0b'; default: return '#94a3b8'; }
  };

  return (
    <View style={s.root}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <MaterialIcons name="arrow-back" size={24} color={C.t1} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Learning Path</Text>
        <View style={{ width: 24 }} />
      </View>

      {/* Session Info */}
      {session && (
        <View style={s.sessionCard}>
          <Text style={s.sessionTitle}>{session.title}</Text>
          <Text style={s.sessionSub}>{session.topic} • {session.trainer_name || 'TBD'}</Text>
          {session.description && <Text style={s.sessionDesc}>{session.description}</Text>}
        </View>
      )}

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 80 }}>
        {isLoading ? (
          <ActivityIndicator size="large" color={C.primary} style={{ marginTop: 40 }} />
        ) : (
          <>
            {/* Assessment Section */}
            <View style={s.section}>
              <Text style={s.sectionTitle}>Assessments</Text>
              <View style={s.actionRow}>
                {session?.pre_test_enabled && (
                  <TouchableOpacity style={s.assessmentCard} onPress={() => navigation.navigate('Quiz', { sessionId: session.id, type: 'PRE_TEST', topic: session.topic })}>
                    <MaterialIcons name="quiz" size={28} color={C.warning} />
                    <Text style={s.assessmentTxt}>Pre-Test</Text>
                  </TouchableOpacity>
                )}
                {session?.post_test_enabled && (
                  <TouchableOpacity style={s.assessmentCard} onPress={() => navigation.navigate('Quiz', { sessionId: session.id, type: 'POST_TEST', topic: session.topic })}>
                    <MaterialIcons name="quiz" size={28} color={C.success} />
                    <Text style={s.assessmentTxt}>Post-Test</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>

            {/* Materials */}
            <View style={s.section}>
              <Text style={s.sectionTitle}>Training Materials ({materials.length})</Text>
              {materials.length === 0 ? (
                <View style={s.emptyCard}>
                  <MaterialIcons name="folder-open" size={40} color={C.tMuted} />
                  <Text style={s.emptyTxt}>No materials available yet</Text>
                </View>
              ) : (
                materials.map((material: any) => (
                  <TouchableOpacity
                    key={material.id}
                    style={s.materialCard}
                    onPress={() => {
                      if (material.file_type?.toUpperCase() === 'VIDEO') {
                        navigation.navigate('VideoPlayer', { material });
                      }
                    }}
                  >
                    <View style={[s.materialIcon, { backgroundColor: getColorForType(material.file_type) + '22' }]}>
                      <MaterialIcons name={getIconForType(material.file_type)} size={24} color={getColorForType(material.file_type)} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.materialTitle} numberOfLines={1}>{material.title}</Text>
                      <Text style={s.materialSub}>{material.file_type || 'Document'} • {material.file_size ? `${(material.file_size / 1024 / 1024).toFixed(1)} MB` : 'N/A'}</Text>
                    </View>
                    <MaterialIcons name="download" size={22} color={C.primary} />
                  </TouchableOpacity>
                ))
              )}
            </View>

            {/* Flashcards */}
            <View style={s.section}>
              <TouchableOpacity style={s.flashcardBtn} onPress={() => navigation.navigate('Flashcards', { topic: session?.topic })}>
                <MaterialIcons name="style" size={24} color={C.primary} />
                <Text style={s.flashcardTxt}>Study Flashcards</Text>
                <MaterialIcons name="chevron-right" size={22} color={C.tMuted} />
              </TouchableOpacity>
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const getStyles = (C: any) => StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 56, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: C.border },
  headerTitle: { fontSize: 18, fontWeight: '700', color: C.t1 },
  sessionCard: { marginHorizontal: 16, marginTop: 16, backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.border, padding: 16, gap: 6 },
  sessionTitle: { fontSize: 18, fontWeight: '700', color: C.t1 },
  sessionSub: { fontSize: 13, color: C.tMuted },
  sessionDesc: { fontSize: 13, color: C.tMuted, lineHeight: 19 },
  section: { paddingHorizontal: 16, paddingTop: 20 },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: C.t1, marginBottom: 12 },
  actionRow: { flexDirection: 'row', gap: 12 },
  assessmentCard: { flex: 1, backgroundColor: C.card, borderRadius: 12, borderWidth: 1, borderColor: C.border, padding: 20, alignItems: 'center', gap: 8 },
  assessmentTxt: { fontSize: 13, fontWeight: '700', color: C.t1 },
  materialCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.card, borderRadius: 12, borderWidth: 1, borderColor: C.border, padding: 14, marginBottom: 8 },
  materialIcon: { width: 44, height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  materialTitle: { fontSize: 14, fontWeight: '600', color: C.t1 },
  materialSub: { fontSize: 12, color: C.tMuted, marginTop: 2 },
  flashcardBtn: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.card, borderRadius: 12, borderWidth: 1, borderColor: C.border, padding: 16 },
  flashcardTxt: { flex: 1, fontSize: 15, fontWeight: '600', color: C.t1 },
  emptyCard: { backgroundColor: C.card, borderRadius: 12, borderWidth: 1, borderColor: C.border, padding: 32, alignItems: 'center', gap: 8 },
  emptyTxt: { color: C.tMuted, fontSize: 14 },
});
