import type {
  AdaptivePracticeState,
  AdaptiveTierId,
  DashboardTelemetry,
  QuizResultRecord,
  TopicMasteryMapNode,
} from '@looplearn/shared';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { getFirebaseClientDb } from './firebase';

import { purgeLegacyClientCaches } from './studentSubjects';

function scopedPracticeKey(uid: string | undefined): string {
  return `looplearn_adaptive_practice_v2_${uid || 'anon'}`;
}

export function tierForAccuracy(accuracy: number): AdaptiveTierId {
  if (accuracy < 40) return 'beginner';
  if (accuracy < 70) return 'intermediate';
  if (accuracy < 90) return 'advanced';
  return 'expert';
}

export function tierLabel(tier: AdaptiveTierId): string {
  switch (tier) {
    case 'beginner':
      return 'Beginner (<40%)';
    case 'intermediate':
      return 'Foundational & Intermediate (40–69%)';
    case 'advanced':
      return 'Advanced Application (70–89%)';
    case 'expert':
      return 'Expert Conceptual (90%+)';
  }
}

export function buildAdaptiveStateFromHistory(
  telemetry: DashboardTelemetry,
  quizResults: QuizResultRecord[],
): AdaptivePracticeState {
  const nodeMap = new Map<string, TopicMasteryMapNode>();
  const mistakesByTopic: Record<string, string[]> = {};

  // 1. Seed from weak concepts in dashboard telemetry
  for (const wc of telemetry.weakConcepts) {
    nodeMap.set(wc.topic, {
      topic: wc.topic,
      subject: wc.subject,
      mastery: wc.mastery,
      tier: tierForAccuracy(wc.mastery),
      attemptsCount: 2,
      mistakeCount: 1,
      lastErrorPattern: wc.errorPattern,
    });
    mistakesByTopic[wc.topic] = [wc.errorPattern];
  }

  // 2. Seed from subject performance baseline if not already present
  for (const sp of telemetry.subjectPerformance) {
    if (!nodeMap.has(sp.subject)) {
      nodeMap.set(sp.subject, {
        topic: sp.subject,
        subject: sp.subject,
        mastery: sp.mastery,
        tier: tierForAccuracy(sp.mastery),
        attemptsCount: 3,
        mistakeCount: sp.mastery < 70 ? 1 : 0,
      });
    }
  }

  // 3. Merge real quiz results (incorrect answers + topic mastery)
  for (const quiz of quizResults) {
    for (const tm of quiz.topicMastery) {
      const existing = nodeMap.get(tm.topic);
      const blendedMastery = existing
        ? Math.round((existing.mastery + tm.accuracy) / 2)
        : tm.accuracy;

      const missedInTopic = quiz.questionResults.filter(
        (q) => q.subtopic === tm.topic && !q.isCorrect,
      );

      if (missedInTopic.length > 0) {
        const list = mistakesByTopic[tm.topic] ?? [];
        for (const m of missedInTopic) {
          if (m.aiFeedback && !list.includes(m.aiFeedback)) {
            list.push(m.aiFeedback);
          }
        }
        mistakesByTopic[tm.topic] = list.slice(0, 6);
      }

      nodeMap.set(tm.topic, {
        topic: tm.topic,
        subject: quiz.subject,
        mastery: blendedMastery,
        tier: tierForAccuracy(blendedMastery),
        attemptsCount: (existing?.attemptsCount ?? 0) + tm.total,
        mistakeCount: (existing?.mistakeCount ?? 0) + missedInTopic.length,
        lastErrorPattern:
          missedInTopic[0]?.aiFeedback ?? existing?.lastErrorPattern,
      });
    }
  }

  return {
    masteryNodes: Array.from(nodeMap.values()),
    repeatedMistakesByTopic: mistakesByTopic,
    attemptLogs: [],
    updatedAt: new Date().toISOString(),
  };
}

export async function loadAdaptivePracticeState(
  uid: string | undefined,
  telemetry: DashboardTelemetry,
  quizResults: QuizResultRecord[],
): Promise<AdaptivePracticeState> {
  purgeLegacyClientCaches();
  const baseline = buildAdaptiveStateFromHistory(telemetry, quizResults);

  if (!uid) {
    return baseline;
  }

  const db = getFirebaseClientDb();
  if (!db) return baseline;

  try {
    const ref = doc(db, 'users', uid, 'adaptive_practice', 'state');
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const saved = snap.data() as AdaptivePracticeState;
      if ((saved.masteryNodes?.length ?? 0) === 0 && baseline.masteryNodes.length > 0) {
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

export async function saveAdaptivePracticeState(
  uid: string | undefined,
  state: AdaptivePracticeState,
): Promise<void> {
  const payload: AdaptivePracticeState = {
    ...state,
    updatedAt: new Date().toISOString(),
  };

  if (!uid) return;
  try {
    localStorage.setItem(scopedPracticeKey(uid), JSON.stringify(payload));
  } catch {
    // Ignore localStorage quota issues
  }
  const db = getFirebaseClientDb();
  if (!db) return;

  try {
    const ref = doc(db, 'users', uid, 'adaptive_practice', 'state');
    await setDoc(ref, payload, { merge: true });
  } catch {
    // Non-blocking persistence
  }
}
