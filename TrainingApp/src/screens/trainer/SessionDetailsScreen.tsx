import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, TextInput, StyleSheet, ActivityIndicator, Alert } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { useThemeStore } from '../../theme';
import { useSessionsStore } from '../../stores/sessionsStore';
import { useEnrollmentStore } from '../../stores/enrollmentStore';
import { supabase, TABLES } from '../../config/supabase';

export default function SessionDetailsScreen({ navigation, route }: any) {
  const { C } = useThemeStore();
  const s = getStyles(C);
  const sessionId = route?.params?.sessionId;
  const { currentSession, fetchSessionById, isLoading } = useSessionsStore();
  const { sessionEnrollments, fetchSessionEnrollments } = useEnrollmentStore();

  const [tab, setTab] = useState<'info' | 'materials' | 'quiz' | 'attendance'>('info');
  const [attendanceRecords, setAttendanceRecords] = useState<any[]>([]);
  const [materials, setMaterials] = useState<any[]>([]);
  const [uploading, setUploading] = useState(false);

  // Material form
  const [matTitle, setMatTitle] = useState('');
  const [matUrl, setMatUrl] = useState('');
  const [matType, setMatType] = useState<'VIDEO' | 'PDF' | 'DOCUMENT'>('PDF');
  const [matMode, setMatMode] = useState<'file' | 'url'>('file');

  // Quiz form
  const [quizType, setQuizType] = useState<'PRE_TEST' | 'POST_TEST'>('PRE_TEST');
  const [questions, setQuestions] = useState<any[]>([]);
  const [qText, setQText] = useState('');
  const [opts, setOpts] = useState(['', '', '', '']);
  const [correct, setCorrect] = useState(0);

  useEffect(() => {
    if (sessionId) {
      fetchSessionById(sessionId);
      fetchSessionEnrollments(sessionId);
      fetchLiveAttendance();
      fetchMaterials();
      fetchQuestions();
    }
  }, [sessionId]);

  const fetchLiveAttendance = async () => {
    const { data: att } = await supabase.from(TABLES.ATTENDANCE).select('*').eq('session_id', sessionId).order('check_in_time', { ascending: false });
    if (att && att.length > 0) {
      const uIds = att.map((a: any) => a.user_id);
      const { data: users } = await supabase.from(TABLES.USERS).select('id, full_name, employee_id').in('id', uIds);
      setAttendanceRecords(att.map((a: any) => ({ ...a, user: users?.find((u: any) => u.id === a.user_id) })));
    }
  };

  const fetchMaterials = async () => {
    const { data } = await supabase.from(TABLES.MATERIALS).select('*').eq('session_id', sessionId).order('created_at', { ascending: false });
    setMaterials(data || []);
  };

  const fetchQuestions = async () => {
    const { data } = await supabase.from(TABLES.QUESTION_BANK).select('*').eq('session_id', sessionId).order('created_at', { ascending: true });
    setQuestions(data || []);
  };

  // ─── Upload Material (File) ───
  const handlePickFile = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: matType === 'VIDEO' ? 'video/*' : matType === 'PDF' ? 'application/pdf' : '*/*',
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const file = result.assets[0];
      if (!file) return;

      setUploading(true);
      const fileExt = file.name?.split('.').pop() || 'bin';
      const fileName = `session_${sessionId}_${Date.now()}.${fileExt}`;
      const filePath = `session-materials/${fileName}`;

      try {
        const resp = await fetch(file.uri);
        const blob = await resp.blob();
        const { error } = await supabase.storage.from('materials').upload(filePath, blob, { contentType: file.mimeType || 'application/octet-stream', upsert: true });
        if (!error) {
          const { data: pub } = supabase.storage.from('materials').getPublicUrl(filePath);
          setMatUrl(pub.publicUrl);
        } else {
          setMatUrl(file.uri);
        }
      } catch {
        setMatUrl(file.uri);
      }
      if (!matTitle) setMatTitle(file.name || 'Material');
      setUploading(false);
      Alert.alert('✅ File Ready', file.name || 'File selected');
    } catch (e: any) {
      setUploading(false);
      Alert.alert('Error', e.message);
    }
  };

  const handleSaveMaterial = async () => {
    if (!matTitle.trim() || !matUrl.trim()) { Alert.alert('Error', 'Title and file/URL required'); return; }
    setUploading(true);
    const { error } = await supabase.from(TABLES.MATERIALS).insert({
      session_id: sessionId,
      title: matTitle.trim(),
      material_type: matType,
      content_url: matUrl.trim(),
      created_at: new Date().toISOString(),
    });
    setUploading(false);
    if (error) { Alert.alert('Error', error.message); return; }
    Alert.alert('✅ Saved', 'Material added');
    setMatTitle(''); setMatUrl('');
    fetchMaterials();
  };

  // ─── Quiz Builder ───
  const handleAddQuestion = async () => {
    if (!qText.trim() || opts.some(o => !o.trim())) { Alert.alert('Error', 'Fill question and all 4 options'); return; }
    const { error } = await supabase.from(TABLES.QUESTION_BANK).insert({
      session_id: sessionId,
      question_text: qText.trim(),
      question_type: 'MCQ',
      category: quizType,
      options: JSON.stringify(opts.map((o, i) => ({ text: o.trim(), is_correct: i === correct }))),
      correct_answer: opts[correct].trim(),
      difficulty: 'MEDIUM',
      created_at: new Date().toISOString(),
    });
    if (error) { Alert.alert('Error', error.message); return; }
    setQText(''); setOpts(['', '', '', '']); setCorrect(0);
    fetchQuestions();
    Alert.alert('✅ Added', 'Question saved');
  };

  const handleDeleteQuestion = async (id: number) => {
    await supabase.from(TABLES.QUESTION_BANK).delete().eq('id', id);
    fetchQuestions();
  };

  const session = currentSession;
  if (isLoading || !session) {
    return <View style={[s.root, { alignItems: 'center', justifyContent: 'center' }]}><ActivityIndicator size="large" color={C.primary} /></View>;
  }

  const preQs = questions.filter(q => q.category === 'PRE_TEST');
  const postQs = questions.filter(q => q.category === 'POST_TEST');

  return (
    <View style={s.root}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => navigation.goBack()}><MaterialIcons name="arrow-back" size={24} color={C.t1} /></TouchableOpacity>
        <Text style={s.headerTitle} numberOfLines={1}>{session.title}</Text>
        <TouchableOpacity onPress={() => { fetchLiveAttendance(); fetchMaterials(); fetchQuestions(); }}><MaterialIcons name="refresh" size={24} color={C.primary} /></TouchableOpacity>
      </View>

      {/* Tabs */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ maxHeight: 48 }} contentContainerStyle={{ paddingHorizontal: 12, gap: 6, alignItems: 'center' }}>
        {(['info', 'materials', 'quiz', 'attendance'] as const).map(t => (
          <TouchableOpacity key={t} style={[s.tabBtn, tab === t && s.tabActive]} onPress={() => setTab(t)}>
            <Text style={[s.tabTxt, tab === t && s.tabTxtActive]}>{t === 'info' ? '📋 Info' : t === 'materials' ? '📁 Materials' : t === 'quiz' ? '📝 Quiz' : '✅ Attendance'}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 16, paddingBottom: 80 }}>

        {/* ═══ INFO TAB ═══ */}
        {tab === 'info' && (<>
          <View style={s.card}>
            <View style={[s.badge, { backgroundColor: getCol(session.status) + '22' }]}><Text style={[s.badgeTxt, { color: getCol(session.status) }]}>{session.status}</Text></View>
            <DRow icon="event" label="Date" val={session.scheduled_date ? new Date(session.scheduled_date).toLocaleDateString() : 'TBD'} C={C} />
            <DRow icon="schedule" label="Time" val={`${fmt(session.start_time)} - ${fmt(session.end_time)}`} C={C} />
            <DRow icon="location-on" label="Venue" val={session.venue_name || 'TBD'} C={C} />
            <DRow icon="groups" label="Enrolled" val={`${session.enrolled_count || sessionEnrollments.length || 0} / ${session.max_capacity || '∞'}`} C={C} />
            <DRow icon="quiz" label="Pre-Test" val={session.pre_test_enabled ? '✅ Enabled' : '❌ Disabled'} C={C} />
            <DRow icon="fact-check" label="Post-Test" val={session.post_test_enabled ? '✅ Enabled' : '❌ Disabled'} C={C} />
          </View>
          <TouchableOpacity style={s.actionBtn} onPress={() => navigation.navigate('LiveAttendance', { sessionId })}>
            <MaterialIcons name="how-to-reg" size={20} color="#fff" /><Text style={s.actionBtnTxt}>Mark Attendance</Text>
          </TouchableOpacity>
        </>)}

        {/* ═══ MATERIALS TAB ═══ */}
        {tab === 'materials' && (<>
          <Text style={s.secTitle}>Upload Material</Text>
          <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
            {(['PDF', 'VIDEO', 'DOCUMENT'] as const).map(t => (
              <TouchableOpacity key={t} style={[s.chip, matType === t && s.chipAct]} onPress={() => setMatType(t)}>
                <Text style={[s.chipTxt, matType === t && { color: '#fff' }]}>{t}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
            <TouchableOpacity style={[s.chip, matMode === 'file' && s.chipAct]} onPress={() => setMatMode('file')}>
              <Text style={[s.chipTxt, matMode === 'file' && { color: '#fff' }]}>📂 Local File</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[s.chip, matMode === 'url' && s.chipAct]} onPress={() => setMatMode('url')}>
              <Text style={[s.chipTxt, matMode === 'url' && { color: '#fff' }]}>🔗 URL</Text>
            </TouchableOpacity>
          </View>

          <TextInput style={s.input} placeholder="Material Title" placeholderTextColor={C.tMuted} value={matTitle} onChangeText={setMatTitle} />

          {matMode === 'file' ? (
            <TouchableOpacity style={s.uploadBtn} onPress={handlePickFile} disabled={uploading}>
              {uploading ? <ActivityIndicator color={C.primary} /> : <><MaterialIcons name="cloud-upload" size={24} color={C.primary} /><Text style={{ color: C.primary, fontWeight: '700' }}>{matUrl ? '✅ File Selected' : 'Pick File from Device'}</Text></>}
            </TouchableOpacity>
          ) : (
            <TextInput style={s.input} placeholder="Paste URL here..." placeholderTextColor={C.tMuted} value={matUrl} onChangeText={setMatUrl} autoCapitalize="none" />
          )}

          <TouchableOpacity style={s.saveBtn} onPress={handleSaveMaterial} disabled={uploading}>
            <MaterialIcons name="save" size={18} color="#fff" /><Text style={s.saveBtnTxt}>Save Material</Text>
          </TouchableOpacity>

          {materials.length > 0 && <Text style={[s.secTitle, { marginTop: 20 }]}>Uploaded ({materials.length})</Text>}
          {materials.map((m: any) => (
            <View key={m.id} style={s.matCard}>
              <MaterialIcons name={m.material_type === 'VIDEO' ? 'videocam' : 'description'} size={22} color={C.primary} />
              <View style={{ flex: 1 }}>
                <Text style={s.matTitle}>{m.title}</Text>
                <Text style={s.matSub}>{m.material_type}</Text>
              </View>
            </View>
          ))}
        </>)}

        {/* ═══ QUIZ TAB ═══ */}
        {tab === 'quiz' && (<>
          <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14 }}>
            {session.pre_test_enabled && (
              <TouchableOpacity style={[s.chip, quizType === 'PRE_TEST' && s.chipAct]} onPress={() => setQuizType('PRE_TEST')}>
                <Text style={[s.chipTxt, quizType === 'PRE_TEST' && { color: '#fff' }]}>Pre-Test ({preQs.length})</Text>
              </TouchableOpacity>
            )}
            {session.post_test_enabled && (
              <TouchableOpacity style={[s.chip, quizType === 'POST_TEST' && s.chipAct]} onPress={() => setQuizType('POST_TEST')}>
                <Text style={[s.chipTxt, quizType === 'POST_TEST' && { color: '#fff' }]}>Post-Test ({postQs.length})</Text>
              </TouchableOpacity>
            )}
          </View>

          {!session.pre_test_enabled && !session.post_test_enabled && (
            <Text style={s.emptyTxt}>Tests are disabled for this session. Supervisor can enable them.</Text>
          )}

          {(session.pre_test_enabled || session.post_test_enabled) && (<>
            <Text style={s.secTitle}>Add Question</Text>
            <TextInput style={[s.input, { minHeight: 60 }]} placeholder="Question text..." placeholderTextColor={C.tMuted} value={qText} onChangeText={setQText} multiline />
            {opts.map((o, i) => (
              <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 }}>
                <TouchableOpacity onPress={() => setCorrect(i)}>
                  <MaterialIcons name={correct === i ? 'radio-button-checked' : 'radio-button-unchecked'} size={22} color={correct === i ? '#10b981' : C.tMuted} />
                </TouchableOpacity>
                <TextInput style={[s.input, { flex: 1, marginTop: 0 }]} placeholder={`Option ${String.fromCharCode(65 + i)}`} placeholderTextColor={C.tMuted} value={o} onChangeText={v => { const n = [...opts]; n[i] = v; setOpts(n); }} />
              </View>
            ))}
            <Text style={{ fontSize: 11, color: C.tMuted, marginTop: 4 }}>Select the radio button next to the correct answer</Text>
            <TouchableOpacity style={s.saveBtn} onPress={handleAddQuestion}>
              <MaterialIcons name="add" size={18} color="#fff" /><Text style={s.saveBtnTxt}>Add Question</Text>
            </TouchableOpacity>

            {/* Existing questions */}
            {(quizType === 'PRE_TEST' ? preQs : postQs).map((q: any, idx: number) => (
              <View key={q.id} style={[s.matCard, { marginTop: 10 }]}>
                <Text style={{ color: C.t1, fontSize: 14, fontWeight: '600', flex: 1 }}>Q{idx + 1}. {q.question_text}</Text>
                <TouchableOpacity onPress={() => handleDeleteQuestion(q.id)}><MaterialIcons name="delete" size={20} color="#ef4444" /></TouchableOpacity>
              </View>
            ))}
          </>)}
        </>)}

        {/* ═══ ATTENDANCE TAB ═══ */}
        {tab === 'attendance' && (<>
          <View style={{ flexDirection: 'row', gap: 12, marginBottom: 16 }}>
            <View style={[s.statBox, { backgroundColor: '#10b98115' }]}><Text style={[s.statVal, { color: '#10b981' }]}>{attendanceRecords.length}</Text><Text style={s.statLbl}>Present</Text></View>
            <View style={[s.statBox, { backgroundColor: '#ef444415' }]}><Text style={[s.statVal, { color: '#ef4444' }]}>{Math.max(0, sessionEnrollments.length - attendanceRecords.length)}</Text><Text style={s.statLbl}>Absent</Text></View>
            <View style={[s.statBox, { backgroundColor: '#3b82f615' }]}><Text style={[s.statVal, { color: '#3b82f6' }]}>{sessionEnrollments.length > 0 ? Math.round((attendanceRecords.length / sessionEnrollments.length) * 100) : 0}%</Text><Text style={s.statLbl}>Rate</Text></View>
          </View>

          <TouchableOpacity style={s.actionBtn} onPress={() => navigation.navigate('LiveAttendance', { sessionId })}>
            <MaterialIcons name="how-to-reg" size={20} color="#fff" /><Text style={s.actionBtnTxt}>Mark Attendance</Text>
          </TouchableOpacity>

          {attendanceRecords.length > 0 && <Text style={[s.secTitle, { marginTop: 16 }]}>Checked In ({attendanceRecords.length})</Text>}
          {attendanceRecords.map((r: any) => (
            <View key={r.id} style={s.matCard}>
              <MaterialIcons name="check-circle" size={20} color="#10b981" />
              <View style={{ flex: 1 }}><Text style={s.matTitle}>{r.user?.full_name || 'Unknown'}</Text><Text style={s.matSub}>{r.user?.employee_id} • {r.check_in_time ? new Date(r.check_in_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}</Text></View>
              <View style={[s.badge, { backgroundColor: '#10b98122' }]}><Text style={[s.badgeTxt, { color: '#10b981' }]}>PRESENT</Text></View>
            </View>
          ))}
        </>)}
      </ScrollView>
    </View>
  );
}

function DRow({ icon, label, val, C }: any) {
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 }}><MaterialIcons name={icon} size={20} color={C.tMuted} /><View style={{ flex: 1 }}><Text style={{ fontSize: 11, color: C.tMuted }}>{label}</Text><Text style={{ fontSize: 14, color: C.t1, fontWeight: '500' }}>{val}</Text></View></View>;
}
function fmt(iso: string) { if (!iso) return 'TBD'; try { return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); } catch { return 'TBD'; } }
function getCol(s: string) { const m: any = { COMPLETED: '#10b981', PUBLISHED: '#3b82f6', ONGOING: '#f59e0b', DRAFT: '#94a3b8', CANCELLED: '#ef4444' }; return m[s] || '#94a3b8'; }

const getStyles = (C: any) => StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 56, paddingBottom: 12 },
  headerTitle: { fontSize: 17, fontWeight: '700', color: C.t1, flex: 1, textAlign: 'center', marginHorizontal: 8 },
  tabBtn: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10, backgroundColor: C.card, borderWidth: 1, borderColor: C.border },
  tabActive: { backgroundColor: C.primary, borderColor: C.primary },
  tabTxt: { fontSize: 13, fontWeight: '700', color: C.tMuted },
  tabTxtActive: { color: '#fff' },
  card: { backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.border, padding: 16, gap: 2 },
  badge: { alignSelf: 'flex-start', borderRadius: 6, paddingHorizontal: 10, paddingVertical: 3, marginBottom: 4 },
  badgeTxt: { fontSize: 10, fontWeight: '700' },
  secTitle: { fontSize: 16, fontWeight: '700', color: C.t1, marginBottom: 10 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, backgroundColor: C.card, borderWidth: 1, borderColor: C.border },
  chipAct: { backgroundColor: C.primary, borderColor: C.primary },
  chipTxt: { fontSize: 13, fontWeight: '600', color: C.tMuted },
  input: { backgroundColor: C.card, borderWidth: 1, borderColor: C.border, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, color: C.t1, marginTop: 8 },
  uploadBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 2, borderColor: C.primary + '44', borderStyle: 'dashed', borderRadius: 12, paddingVertical: 18, marginTop: 10 },
  saveBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: C.primary, borderRadius: 10, paddingVertical: 12, marginTop: 14 },
  saveBtnTxt: { color: '#fff', fontSize: 14, fontWeight: '700' },
  actionBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: C.primary, borderRadius: 12, paddingVertical: 14, marginTop: 14 },
  actionBtnTxt: { color: '#fff', fontSize: 15, fontWeight: '700' },
  matCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.card, borderRadius: 12, padding: 14, borderWidth: 1, borderColor: C.border, marginTop: 8 },
  matTitle: { fontSize: 14, fontWeight: '600', color: C.t1 },
  matSub: { fontSize: 11, color: C.tMuted, marginTop: 2 },
  statBox: { flex: 1, borderRadius: 10, padding: 14, alignItems: 'center' },
  statVal: { fontSize: 22, fontWeight: '800' },
  statLbl: { fontSize: 11, color: C.tMuted, marginTop: 4 },
  emptyTxt: { color: C.tMuted, fontSize: 14, textAlign: 'center', marginTop: 20 },
});
