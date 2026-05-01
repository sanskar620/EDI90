import React, { useEffect } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useThemeStore } from '../../theme';
import { useAuthStore } from '../../stores/authStore';
import { useSessionsStore } from '../../stores/sessionsStore';

export default function ScheduleScreen({ navigation }: any) {
  const { C } = useThemeStore();
  const s = getStyles(C);
  const { user } = useAuthStore();
  const { sessions, isLoading, fetchSessions } = useSessionsStore();

  useEffect(() => {
    if (user?.id) {
      fetchSessions({ trainerId: user.id, role: 'TRAINER', currentUserId: user.id });
    }
  }, [user?.id]);

  // Group sessions by date
  const grouped = sessions.reduce((acc: any, session: any) => {
    const date = session.scheduled_date
      ? new Date(session.scheduled_date).toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
      : 'Unscheduled';
    if (!acc[date]) acc[date] = [];
    acc[date].push(session);
    return acc;
  }, {});

  return (
    <View style={s.root}>
      <View style={s.header}>
        <Text style={s.headerTitle}>My Schedule</Text>
        <TouchableOpacity style={s.addBtn} onPress={() => navigation.navigate('SessionPlanner')}>
          <MaterialIcons name="add" size={24} color={C.white} />
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 80 }}>
        {isLoading ? (
          <ActivityIndicator size="large" color={C.primary} style={{ marginTop: 40 }} />
        ) : sessions.length === 0 ? (
          <View style={s.emptyCard}>
            <MaterialIcons name="event-note" size={48} color={C.tMuted} />
            <Text style={s.emptyTitle}>No sessions scheduled</Text>
            <Text style={s.emptyText}>Create a new training session</Text>
            <TouchableOpacity style={s.createBtn} onPress={() => navigation.navigate('SessionPlanner')}>
              <Text style={s.createBtnTxt}>Create Session</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={s.list}>
            {Object.entries(grouped).map(([date, dateSessions]: [string, any]) => (
              <View key={date}>
                <Text style={s.dateHeader}>{date}</Text>
                {dateSessions.map((session: any) => (
                  <TouchableOpacity
                    key={session.id}
                    style={s.card}
                    onPress={() => navigation.navigate('SessionDetails', { sessionId: session.id })}
                  >
                    <View style={[s.timeBar, { backgroundColor: getStatusColor(session.status) }]} />
                    <View style={s.cardContent}>
                      <View style={s.cardTop}>
                        <Text style={s.cardTitle} numberOfLines={1}>{session.title}</Text>
                        <View style={[s.statusBadge, { backgroundColor: getStatusColor(session.status) + '22' }]}>
                          <Text style={[s.statusTxt, { color: getStatusColor(session.status) }]}>{session.status}</Text>
                        </View>
                      </View>
                      <View style={s.metaRow}>
                        <MaterialIcons name="schedule" size={14} color={C.tMuted} />
                        <Text style={s.metaTxt}>
                          {session.start_time ? new Date(session.start_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'TBD'}
                          {' - '}
                          {session.end_time ? new Date(session.end_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'TBD'}
                        </Text>
                      </View>
                      <View style={s.metaRow}>
                        <MaterialIcons name="location-on" size={14} color={C.tMuted} />
                        <Text style={s.metaTxt}>{session.venue_name || 'TBD'}</Text>
                      </View>
                      <View style={s.metaRow}>
                        <MaterialIcons name="groups" size={14} color={C.tMuted} />
                        <Text style={s.metaTxt}>{session.enrolled_count || 0} / {session.max_capacity || '∞'} enrolled</Text>
                      </View>
                      {/* Action buttons */}
                      <View style={s.actionRow}>
                        <TouchableOpacity 
                          style={s.actionBtn}
                          onPress={() => navigation.navigate('LiveAttendance', { sessionId: session.id, session })}
                        >
                          <MaterialIcons name="how-to-reg" size={16} color={C.primary} />
                          <Text style={s.actionBtnTxt}>Mark Attendance</Text>
                        </TouchableOpacity>
                        <TouchableOpacity 
                          style={s.actionBtn}
                          onPress={() => navigation.navigate('QuizBuilder', { sessionId: session.id })}
                        >
                          <MaterialIcons name="quiz" size={16} color={C.primary} />
                          <Text style={s.actionBtnTxt}>Questions</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  </TouchableOpacity>
                ))}
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

function getStatusColor(status: string): string {
  switch (status) { case 'COMPLETED': return '#10b981'; case 'PUBLISHED': return '#3b82f6'; case 'ONGOING': return '#f59e0b'; case 'DRAFT': return '#94a3b8'; case 'CANCELLED': return '#ef4444'; default: return '#94a3b8'; }
}

const getStyles = (C: any) => StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingTop: 56, paddingBottom: 12 },
  headerTitle: { fontSize: 22, fontWeight: '800', color: C.t1 },
  addBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
  list: { paddingHorizontal: 16, gap: 8 },
  dateHeader: { fontSize: 13, fontWeight: '600', color: C.tMuted, marginTop: 16, marginBottom: 8 },
  card: { flexDirection: 'row', backgroundColor: C.card, borderRadius: 12, borderWidth: 1, borderColor: C.border, overflow: 'hidden', marginBottom: 8 },
  timeBar: { width: 4 },
  cardContent: { flex: 1, padding: 14, gap: 8 },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { fontSize: 15, fontWeight: '700', color: C.t1, flex: 1, marginRight: 8 },
  statusBadge: { borderRadius: 4, paddingHorizontal: 8, paddingVertical: 3 },
  statusTxt: { fontSize: 10, fontWeight: '700' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  metaTxt: { fontSize: 12, color: C.tMuted },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  actionBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, backgroundColor: C.bg, borderWidth: 1, borderColor: C.border },
  actionBtnTxt: { fontSize: 11, fontWeight: '600', color: C.primary },
  emptyCard: { alignItems: 'center', paddingTop: 60, gap: 12 },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: C.t1 },
  emptyText: { fontSize: 13, color: C.tMuted },
  createBtn: { backgroundColor: C.primary, paddingHorizontal: 24, paddingVertical: 12, borderRadius: 8, marginTop: 8 },
  createBtnTxt: { color: C.white, fontSize: 14, fontWeight: '700' },
});
