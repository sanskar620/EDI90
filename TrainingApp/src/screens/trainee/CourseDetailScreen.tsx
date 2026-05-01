import React, { useEffect, useState, useRef, useCallback } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator, Alert, Linking, AppState, AppStateStatus } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { Video, ResizeMode } from 'expo-av';
import * as FileSystem from 'expo-file-system';
import * as ScreenCapture from 'expo-screen-capture';
import { useThemeStore } from '../../theme';
import { useAuthStore } from '../../stores/authStore';
import { useCourseStore } from '../../stores/courseStore';
import { supabase, TABLES } from '../../config/supabase';

export default function CourseDetailScreen({ route, navigation }: any) {
  const { C } = useThemeStore();
  const s = getStyles(C);
  const { user } = useAuthStore();
  const { currentCourseMaterials, fetchCourseMaterials, updateProgress, isLoading } = useCourseStore();
  const { courseId, enrollment } = route.params;
  const course = enrollment?.course;

  const [completedItems, setCompletedItems] = useState<Set<number>>(new Set());
  const [activeQuiz, setActiveQuiz] = useState<any>(null);
  const [quizAnswers, setQuizAnswers] = useState<Record<number, number>>({});
  const [quizSubmitted, setQuizSubmitted] = useState(false);
  const [quizScore, setQuizScore] = useState<{ correct: number; total: number; pct: number; passed: boolean } | null>(null);
  const [pastAttempts, setPastAttempts] = useState<any[]>([]);
  const [activeVideo, setActiveVideo] = useState<any>(null);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);
  const [downloadedFiles, setDownloadedFiles] = useState<Record<number, string>>({});

  // App state tracking for quiz anti-cheat
  const appState = useRef(AppState.currentState);
  const quizRef = useRef(activeQuiz);
  quizRef.current = activeQuiz;
  const answersRef = useRef(quizAnswers);
  answersRef.current = quizAnswers;

  useEffect(() => {
    if (courseId) fetchCourseMaterials(courseId);
    loadDownloadedFiles();
  }, [courseId]);

  // Screen capture prevention
  useEffect(() => {
    ScreenCapture.preventScreenCaptureAsync();
    return () => {
      ScreenCapture.allowScreenCaptureAsync();
    };
  }, []);

  // App switch detection during quiz
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (quizRef.current && appState.current === 'active' && nextState.match(/inactive|background/)) {
        Alert.alert('⚠️ Warning', 'Switching apps during a quiz is not allowed. Your quiz will be auto-submitted.');
        handleQuizAutoSubmit();
      }
      appState.current = nextState;
    });
    return () => subscription.remove();
  }, []);

  const loadDownloadedFiles = async () => {
    try {
      const dir = `${FileSystem.documentDirectory}course_${courseId}/`;
      const info = await FileSystem.getInfoAsync(dir);
      if (info.exists) {
        const files = await FileSystem.readDirectoryAsync(dir);
        const map: Record<number, string> = {};
        files.forEach(f => {
          const match = f.match(/^material_(\d+)/);
          if (match) map[parseInt(match[1])] = dir + f;
        });
        setDownloadedFiles(map);
      }
    } catch {}
  };

  const handleDownload = async (material: any) => {
    if (!material.content_url) return;
    setDownloadingId(material.id);
    try {
      const dir = `${FileSystem.documentDirectory}course_${courseId}/`;
      await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
      const ext = material.content_url.split('.').pop()?.split('?')[0] || 'bin';
      const localPath = `${dir}material_${material.id}.${ext}`;

      const download = FileSystem.createDownloadResumable(material.content_url, localPath);
      const result = await download.downloadAsync();
      if (result?.uri) {
        setDownloadedFiles(prev => ({ ...prev, [material.id]: result.uri }));
        Alert.alert('✅ Downloaded', `${material.title} saved for offline viewing`);
      }
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Download failed');
    }
    setDownloadingId(null);
  };

  const handleMaterialPress = async (material: any) => {
    if (material.material_type === 'QUIZ') {
      // Load past attempts
      await loadQuizAttempts(material.id);
      setActiveQuiz(material);
      setQuizAnswers({});
      setQuizSubmitted(false);
      setQuizScore(null);
      return;
    }

    if (material.material_type === 'VIDEO') {
      const uri = downloadedFiles[material.id] || material.content_url;
      if (uri) {
        setActiveVideo({ ...material, uri });
        markCompleted(material.id);
        return;
      }
    }

    // PDF/Document — open
    const uri = downloadedFiles[material.id] || material.content_url;
    if (uri) {
      try {
        await Linking.openURL(uri);
      } catch {
        Alert.alert('Error', 'Could not open document');
      }
    }

    markCompleted(material.id);
  };

  const markCompleted = async (materialId: number) => {
    const next = new Set(completedItems);
    next.add(materialId);
    setCompletedItems(next);
    if (user?.id && currentCourseMaterials.length > 0) {
      const newProgress = Math.round((next.size / currentCourseMaterials.length) * 100);
      await updateProgress(courseId, user.id, newProgress);
    }
  };

  const loadQuizAttempts = async (materialId: number) => {
    if (!user?.id) return;
    const { data } = await supabase
      .from(TABLES.QUIZ_ATTEMPTS)
      .select('*')
      .eq('material_id', materialId)
      .eq('user_id', user.id)
      .order('created_at', { ascending: false });
    setPastAttempts(data || []);
  };

  const handleQuizAutoSubmit = () => {
    if (!quizRef.current?.quiz_data?.questions) return;
    submitQuizInternal(quizRef.current, answersRef.current, true);
  };

  const handleQuizSubmit = async () => {
    if (!activeQuiz?.quiz_data?.questions) return;
    const questions = activeQuiz.quiz_data.questions;
    if (Object.keys(quizAnswers).length < questions.length) {
      Alert.alert('Incomplete', 'Please answer all questions before submitting');
      return;
    }
    submitQuizInternal(activeQuiz, quizAnswers, false);
  };

  const submitQuizInternal = async (quiz: any, answers: Record<number, number>, autoSubmitted: boolean) => {
    const questions = quiz.quiz_data?.questions || [];
    let correct = 0;
    questions.forEach((q: any) => {
      if (answers[q.id] === q.correct) correct++;
    });
    const pct = questions.length > 0 ? Math.round((correct / questions.length) * 100) : 0;
    const passed = pct >= 70;

    setQuizSubmitted(true);
    setQuizScore({ correct, total: questions.length, pct, passed });

    // Save to Supabase
    const attemptNum = (pastAttempts.length || 0) + 1;
    await supabase.from(TABLES.QUIZ_ATTEMPTS).insert({
      course_id: courseId,
      material_id: quiz.id,
      user_id: user!.id,
      quiz_type: 'COURSE',
      score: pct,
      total_questions: questions.length,
      correct_answers: correct,
      passed,
      attempt_number: attemptNum,
      answers_json: answers,
      created_at: new Date().toISOString(),
    });

    if (passed) {
      markCompleted(quiz.id);
    }

    if (autoSubmitted) {
      setQuizSubmitted(true);
    }
  };

  const handleRetakeQuiz = () => {
    setQuizAnswers({});
    setQuizSubmitted(false);
    setQuizScore(null);
  };

  const getMaterialIcon = (type: string): any => {
    switch (type) {
      case 'VIDEO': return 'play-circle-filled';
      case 'PDF': return 'picture-as-pdf';
      case 'QUIZ': return 'quiz';
      case 'DOCUMENT': return 'description';
      default: return 'insert-drive-file';
    }
  };

  const getMaterialColor = (type: string) => {
    switch (type) {
      case 'VIDEO': return '#3b82f6';
      case 'PDF': return '#ef4444';
      case 'QUIZ': return '#f59e0b';
      case 'DOCUMENT': return '#10b981';
      default: return '#6b7280';
    }
  };

  // ── VIDEO PLAYER ──
  if (activeVideo) {
    return (
      <View style={s.root}>
        <View style={s.header}>
          <TouchableOpacity onPress={() => setActiveVideo(null)}>
            <MaterialIcons name="arrow-back" size={24} color={C.t1} />
          </TouchableOpacity>
          <Text style={s.headerTitle} numberOfLines={1}>{activeVideo.title}</Text>
          <View style={{ width: 24 }} />
        </View>
        <View style={{ flex: 1, backgroundColor: '#000', justifyContent: 'center' }}>
          <Video
            source={{ uri: activeVideo.uri }}
            style={{ width: '100%', height: 300 }}
            useNativeControls
            resizeMode={ResizeMode.CONTAIN}
            shouldPlay
          />
        </View>
        <View style={{ padding: 16 }}>
          {activeVideo.description && <Text style={s.courseDesc}>{activeVideo.description}</Text>}
        </View>
      </View>
    );
  }

  // ── QUIZ VIEW ──
  if (activeQuiz) {
    const questions = activeQuiz.quiz_data?.questions || [];
    return (
      <View style={s.root}>
        <View style={s.header}>
          <TouchableOpacity onPress={() => { if (!quizSubmitted) { Alert.alert('Leave Quiz?', 'Your progress will be lost.', [{ text: 'Stay' }, { text: 'Leave', style: 'destructive', onPress: () => setActiveQuiz(null) }]); } else { setActiveQuiz(null); } }}>
            <MaterialIcons name="arrow-back" size={24} color={C.t1} />
          </TouchableOpacity>
          <Text style={s.headerTitle} numberOfLines={1}>{activeQuiz.title}</Text>
          <View style={{ width: 24 }} />
        </View>

        {/* Past attempts banner */}
        {pastAttempts.length > 0 && !quizSubmitted && (
          <View style={s.attemptsBanner}>
            <MaterialIcons name="history" size={18} color="#f59e0b" />
            <Text style={s.attemptsText}>
              Attempt #{pastAttempts.length + 1} • Best: {Math.max(...pastAttempts.map((a: any) => a.score))}%
            </Text>
          </View>
        )}

        {/* Score Result Card */}
        {quizSubmitted && quizScore && (
          <View style={[s.scoreCard, { backgroundColor: quizScore.passed ? '#10b98118' : '#ef444418' }]}>
            <Text style={s.scoreEmoji}>{quizScore.passed ? '🎉' : '😔'}</Text>
            <Text style={[s.scoreTitle, { color: quizScore.passed ? '#10b981' : '#ef4444' }]}>
              {quizScore.passed ? 'PASSED!' : 'FAILED'}
            </Text>
            <Text style={s.scorePct}>{quizScore.correct}/{quizScore.total} correct ({quizScore.pct}%)</Text>
            <Text style={s.scoreThreshold}>Passing: 70%</Text>
            {!quizScore.passed && (
              <TouchableOpacity style={s.retakeBtn} onPress={handleRetakeQuiz}>
                <MaterialIcons name="refresh" size={20} color="#fff" />
                <Text style={s.retakeBtnTxt}>Retake Quiz</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
          {questions.map((q: any, qi: number) => (
            <View key={q.id} style={s.questionCard}>
              <Text style={s.questionNum}>Question {qi + 1}</Text>
              <Text style={s.questionText}>{q.question}</Text>
              <View style={s.optionsList}>
                {q.options.map((opt: string, oi: number) => {
                  const selected = quizAnswers[q.id] === oi;
                  const isCorrect = quizSubmitted && oi === q.correct;
                  const isWrong = quizSubmitted && selected && oi !== q.correct;

                  return (
                    <TouchableOpacity
                      key={oi}
                      style={[s.optionBtn, selected && s.optionBtnSelected, isCorrect && s.optionBtnCorrect, isWrong && s.optionBtnWrong]}
                      onPress={() => { if (!quizSubmitted) setQuizAnswers({ ...quizAnswers, [q.id]: oi }); }}
                      disabled={quizSubmitted}
                    >
                      <View style={[s.optionRadio, selected && s.optionRadioSelected, isCorrect && s.optionRadioCorrect]}>
                        {(selected || isCorrect) && <View style={s.optionRadioDot} />}
                      </View>
                      <Text style={[s.optionText, selected && s.optionTextSelected]}>{opt}</Text>
                      {isCorrect && <MaterialIcons name="check-circle" size={18} color="#10b981" />}
                      {isWrong && <MaterialIcons name="cancel" size={18} color="#ef4444" />}
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          ))}

          {!quizSubmitted && (
            <TouchableOpacity style={s.submitBtn} onPress={handleQuizSubmit}>
              <MaterialIcons name="send" size={20} color="#fff" />
              <Text style={s.submitBtnTxt}>Submit Quiz</Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      </View>
    );
  }

  // ── MAIN COURSE DETAIL VIEW ──
  return (
    <View style={s.root}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <MaterialIcons name="arrow-back" size={24} color={C.t1} />
        </TouchableOpacity>
        <Text style={s.headerTitle} numberOfLines={1}>{course?.title || 'Course'}</Text>
        <View style={{ width: 24 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        <View style={s.infoSection}>
          <View style={[s.topicBadge, { backgroundColor: '#3b82f618' }]}>
            <Text style={[s.topicTxt, { color: '#3b82f6' }]}>{(course?.topic || 'General').toUpperCase()}</Text>
          </View>
          <Text style={s.courseTitle}>{course?.title}</Text>
          {course?.description && <Text style={s.courseDesc}>{course.description}</Text>}

          <View style={s.progressCard}>
            <Text style={s.progressLabel}>Your Progress</Text>
            <View style={s.progressRow}>
              <View style={s.progressBarBg}>
                <View style={[s.progressBarFill, { width: `${Math.min(enrollment?.progress || 0, 100)}%` }]} />
              </View>
              <Text style={s.progressPct}>{Math.round(enrollment?.progress || 0)}%</Text>
            </View>
            <Text style={s.progressSub}>{completedItems.size}/{currentCourseMaterials.length} items completed</Text>
          </View>
        </View>

        <View style={s.materialsSection}>
          <Text style={s.sectionTitle}>Course Content</Text>

          {isLoading ? (
            <ActivityIndicator size="large" color={C.primary} style={{ marginTop: 20 }} />
          ) : currentCourseMaterials.length === 0 ? (
            <View style={s.emptyCard}>
              <MaterialIcons name="folder-open" size={40} color={C.tMuted} />
              <Text style={s.emptyTxt}>No materials added yet</Text>
            </View>
          ) : (
            <View style={s.materialsList}>
              {currentCourseMaterials.map((material: any, index: number) => {
                const color = getMaterialColor(material.material_type);
                const isCompleted = completedItems.has(material.id);
                const isDownloaded = !!downloadedFiles[material.id];

                return (
                  <TouchableOpacity key={material.id} style={s.materialCard} onPress={() => handleMaterialPress(material)}>
                    <View style={s.materialLeft}>
                      <View style={[s.materialNumCircle, isCompleted && { backgroundColor: '#10b981' }]}>
                        {isCompleted ? (
                          <MaterialIcons name="check" size={16} color="#fff" />
                        ) : (
                          <Text style={s.materialNum}>{index + 1}</Text>
                        )}
                      </View>
                    </View>
                    <View style={s.materialBody}>
                      <Text style={s.materialTitle}>{material.title}</Text>
                      {material.description && <Text style={s.materialDesc} numberOfLines={2}>{material.description}</Text>}
                      <View style={s.materialMeta}>
                        <View style={[s.materialTypeBadge, { backgroundColor: color + '18' }]}>
                          <MaterialIcons name={getMaterialIcon(material.material_type)} size={12} color={color} />
                          <Text style={[s.materialTypeTxt, { color }]}>{material.material_type}</Text>
                        </View>
                        {material.duration_seconds && (
                          <Text style={s.durationTxt}>{Math.round(material.duration_seconds / 60)} min</Text>
                        )}
                        {isDownloaded && (
                          <View style={s.downloadedBadge}>
                            <MaterialIcons name="offline-pin" size={12} color="#10b981" />
                            <Text style={s.downloadedTxt}>Offline</Text>
                          </View>
                        )}
                      </View>
                    </View>
                    <View style={{ gap: 4, alignItems: 'center' }}>
                      <MaterialIcons
                        name={material.material_type === 'QUIZ' ? 'quiz' : 'play-arrow'}
                        size={24}
                        color={C.primary}
                      />
                      {material.material_type !== 'QUIZ' && !isDownloaded && (
                        <TouchableOpacity onPress={() => handleDownload(material)} disabled={downloadingId === material.id}>
                          {downloadingId === material.id ? (
                            <ActivityIndicator size="small" color={C.primary} />
                          ) : (
                            <MaterialIcons name="download" size={20} color={C.tMuted} />
                          )}
                        </TouchableOpacity>
                      )}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const getStyles = (C: any) => StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 56, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: C.border },
  headerTitle: { fontSize: 17, fontWeight: '700', color: C.t1, flex: 1, textAlign: 'center' },
  infoSection: { padding: 16, gap: 10 },
  topicBadge: { borderRadius: 6, paddingHorizontal: 10, paddingVertical: 4, alignSelf: 'flex-start' },
  topicTxt: { fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  courseTitle: { fontSize: 22, fontWeight: '800', color: C.t1, lineHeight: 28 },
  courseDesc: { fontSize: 14, color: C.tMuted, lineHeight: 20 },
  progressCard: { backgroundColor: C.card, borderRadius: 14, padding: 16, borderWidth: 1, borderColor: C.border, gap: 8, marginTop: 4 },
  progressLabel: { fontSize: 13, fontWeight: '700', color: C.tMuted },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  progressBarBg: { flex: 1, height: 10, backgroundColor: C.border, borderRadius: 5, overflow: 'hidden' },
  progressBarFill: { height: '100%', borderRadius: 5, backgroundColor: '#3b82f6' },
  progressPct: { fontSize: 16, fontWeight: '800', color: C.t1, minWidth: 40 },
  progressSub: { fontSize: 12, color: C.tMuted },
  materialsSection: { padding: 16 },
  sectionTitle: { fontSize: 18, fontWeight: '700', color: C.t1, marginBottom: 12 },
  materialsList: { gap: 10 },
  materialCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.card, borderRadius: 14, padding: 14, borderWidth: 1, borderColor: C.border, gap: 12 },
  materialLeft: {},
  materialNumCircle: { width: 32, height: 32, borderRadius: 16, backgroundColor: C.primary + '22', alignItems: 'center', justifyContent: 'center' },
  materialNum: { fontSize: 14, fontWeight: '700', color: C.primary },
  materialBody: { flex: 1, gap: 4 },
  materialTitle: { fontSize: 15, fontWeight: '700', color: C.t1 },
  materialDesc: { fontSize: 12, color: C.tMuted, lineHeight: 16 },
  materialMeta: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 },
  materialTypeBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 4, paddingHorizontal: 6, paddingVertical: 2 },
  materialTypeTxt: { fontSize: 10, fontWeight: '700' },
  durationTxt: { fontSize: 11, color: C.tMuted },
  downloadedBadge: { flexDirection: 'row', alignItems: 'center', gap: 2, backgroundColor: '#10b98118', borderRadius: 4, paddingHorizontal: 6, paddingVertical: 2 },
  downloadedTxt: { fontSize: 10, fontWeight: '700', color: '#10b981' },
  emptyCard: { alignItems: 'center', paddingVertical: 40, gap: 8 },
  emptyTxt: { fontSize: 14, color: C.tMuted },
  // Quiz
  attemptsBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#f59e0b18', paddingHorizontal: 16, paddingVertical: 10 },
  attemptsText: { fontSize: 13, fontWeight: '600', color: '#f59e0b' },
  scoreCard: { margin: 16, borderRadius: 16, padding: 24, alignItems: 'center', gap: 8 },
  scoreEmoji: { fontSize: 48 },
  scoreTitle: { fontSize: 24, fontWeight: '900' },
  scorePct: { fontSize: 16, fontWeight: '600', color: C.t1 },
  scoreThreshold: { fontSize: 12, color: C.tMuted },
  retakeBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#f59e0b', borderRadius: 12, paddingHorizontal: 24, paddingVertical: 12, marginTop: 12 },
  retakeBtnTxt: { color: '#fff', fontSize: 15, fontWeight: '700' },
  questionCard: { backgroundColor: C.card, borderRadius: 14, padding: 16, borderWidth: 1, borderColor: C.border, marginBottom: 14, gap: 10 },
  questionNum: { fontSize: 11, fontWeight: '700', color: C.primary, textTransform: 'uppercase' },
  questionText: { fontSize: 16, fontWeight: '700', color: C.t1, lineHeight: 22 },
  optionsList: { gap: 8 },
  optionBtn: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 10, backgroundColor: C.bg, borderWidth: 1, borderColor: C.border },
  optionBtnSelected: { borderColor: C.primary, backgroundColor: C.primary + '10' },
  optionBtnCorrect: { borderColor: '#10b981', backgroundColor: '#10b98115' },
  optionBtnWrong: { borderColor: '#ef4444', backgroundColor: '#ef444415' },
  optionRadio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  optionRadioSelected: { borderColor: C.primary },
  optionRadioCorrect: { borderColor: '#10b981' },
  optionRadioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: C.primary },
  optionText: { flex: 1, fontSize: 14, color: C.t1 },
  optionTextSelected: { fontWeight: '600' },
  submitBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: C.primary, borderRadius: 12, paddingVertical: 14, marginTop: 8 },
  submitBtnTxt: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
