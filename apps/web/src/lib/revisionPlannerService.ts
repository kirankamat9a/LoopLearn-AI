import type {
  AdaptivePracticeState,
  DashboardTelemetry,
  RevisionPlannerState,
  RevisionTaskItem,
  WeekdayShort,
} from '@looplearn/shared';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { apiClient } from './apiClient';
import { getFirebaseClientDb } from './firebase';

import { purgeLegacyClientCaches } from './studentSubjects';

function scopedRevisionKey(uid: string | undefined): string {
  return `looplearn_revision_planner_v2_${uid || 'anon'}`;
}
const WEEKDAYS: WeekdayShort[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function nextSpacedInterval(currentDays: number): number {
  if (currentDays < 3) return 3;
  if (currentDays < 7) return 7;
  if (currentDays < 14) return 14;
  return 30;
}

export function addDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString();
}

export function buildPriorityRevisionState(
  telemetry: DashboardTelemetry,
  practiceState: AdaptivePracticeState | null,
  dailyBudgetMinutes = 45,
): RevisionPlannerState {
  const nodes = practiceState?.masteryNodes ?? [];
  const sortedByWeakness =
    nodes.length > 0
      ? [...nodes].sort((a, b) => a.mastery - b.mastery || b.mistakeCount - a.mistakeCount)
      : telemetry.weakConcepts.map((wc) => ({
          topic: wc.topic,
          subject: wc.subject,
          mastery: wc.mastery,
          mistakeCount: 1,
          lastErrorPattern: wc.errorPattern,
        }));

  const tasks: RevisionTaskItem[] = sortedByWeakness.slice(0, 7).map((item, idx) => {
    const priorityScore = Math.min(
      99,
      Math.max(25, Math.round(100 - item.mastery + item.mistakeCount * 7)),
    );
    const intervalDays = item.mastery < 60 ? 1 : item.mastery < 80 ? 3 : 7;

    return {
      id: `rev-task-${idx + 1}`,
      topic: item.topic,
      subject: item.subject,
      scheduledDay: WEEKDAYS[idx % WEEKDAYS.length],
      durationMinutes: item.mastery < 60 ? 25 : 15,
      priorityScore,
      intervalDays,
      repetitionCount: 0,
      nextReviewAt: addDaysIso(intervalDays),
      status: 'pending',
      sourceReason:
        item.mastery < 70
          ? `Weak concept (${item.mastery}% mastery · priority remediation)`
          : `Spaced retention check (${item.mastery}% mastery)`,
    };
  });

  return {
    tasks,
    exams: [],
    dailyBudgetMinutes,
    updatedAt: new Date().toISOString(),
  };
}

export async function loadRevisionPlannerState(
  uid: string | undefined,
  telemetry: DashboardTelemetry,
  practiceState: AdaptivePracticeState | null,
  dailyBudgetMinutes = 45,
): Promise<RevisionPlannerState> {
  purgeLegacyClientCaches();
  const baseline = buildPriorityRevisionState(telemetry, practiceState, dailyBudgetMinutes);

  if (!uid) {
    return baseline;
  }

  const db = getFirebaseClientDb();
  if (!db) return baseline;

  try {
    const ref = doc(db, 'users', uid, 'revision_planner', 'state');
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const saved = snap.data() as RevisionPlannerState;
      if ((saved.tasks?.length ?? 0) === 0 && baseline.tasks.length > 0) {
        await setDoc(ref, baseline, { merge: true });
        return baseline;
      }
      return saved;
    }
    return baseline;
  } catch {
    return baseline;
  }
}

export async function saveRevisionPlannerState(
  uid: string | undefined,
  state: RevisionPlannerState,
): Promise<void> {
  const payload: RevisionPlannerState = {
    ...state,
    updatedAt: new Date().toISOString(),
  };

  if (!uid) return;
  try {
    localStorage.setItem(scopedRevisionKey(uid), JSON.stringify(payload));
  } catch {
    // Ignore storage quota issues
  }
  const db = getFirebaseClientDb();
  if (!db) return;

  try {
    await setDoc(doc(db, 'users', uid, 'revision_planner', 'state'), payload, {
      merge: true,
    });
  } catch {
    // Non-blocking persistence
  }

  // Mirror revisionTasks records to secured backend Firestore API
  void Promise.allSettled(payload.tasks.slice(0, 15).map((task) => apiClient.saveRevisionTask(task)));
}
