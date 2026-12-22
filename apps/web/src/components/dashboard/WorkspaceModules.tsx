import type {
  DashboardSectionId,
  DashboardTelemetry,
  StudentProfileDocument,
} from '@looplearn/shared';
import { BookOpen } from 'lucide-react';
import { AdaptiveLearningWorkspace } from '../adaptive/AdaptiveLearningWorkspace';
import { AnalyticsWorkspace } from '../analytics/AnalyticsWorkspace';
import { PdfLearningWorkspace } from '../documents/PdfLearningWorkspace';
import { FlashcardsWorkspace } from '../flashcards/FlashcardsWorkspace';
import { LoopIntelligenceWorkspace } from '../loop/LoopIntelligenceWorkspace';
import { NotesStudioWorkspace } from '../notes/NotesStudioWorkspace';
import { AdaptivePracticeWorkspace } from '../practice/AdaptivePracticeWorkspace';
import { QuizArenaWorkspace } from '../quiz/QuizArenaWorkspace';
import { RevisionPlannerWorkspace } from '../revision/RevisionPlannerWorkspace';
import { AiTutorStudio } from '../tutor/AiTutorStudio';
import { GlassCard } from '../ui/GlassCard';
import { NeonButton } from '../ui/NeonButton';
import { AchievementsWorkspace } from './AchievementsWorkspace';
import { StudentSettingsWorkspace } from './StudentSettingsWorkspace';

interface WorkspaceModulesProps {
  section: Exclude<DashboardSectionId, 'overview'>;
  uid?: string;
  studentName: string;
  focusTopic: string | null;
  telemetry: DashboardTelemetry;
  profile: StudentProfileDocument | null;
  isAuthenticated: boolean;
  onUpdateTelemetry: (updater: (prev: DashboardTelemetry) => DashboardTelemetry) => void;
  onRefreshTelemetry?: () => void;
  onCompleteRevision: (revisionId: string) => void;
  onOpenDiagnostics: () => void;
  onSelectSection: (section: DashboardSectionId, topic?: string) => void;
}

export function WorkspaceModules({
  section,
  uid,
  studentName,
  focusTopic,
  telemetry,
  profile,
  isAuthenticated,
  onUpdateTelemetry,
  onRefreshTelemetry,
  onCompleteRevision: _onCompleteRevision,
  onOpenDiagnostics,
  onSelectSection,
}: WorkspaceModulesProps) {
  // 1. AI Tutor Studio (Full Conversational Professor)
  if (section === 'ai-tutor') {
    return (
      <AiTutorStudio
        uid={uid}
        studentName={studentName}
        focusTopic={focusTopic}
        profile={profile}
        telemetry={telemetry}
        onUpdateTelemetry={onUpdateTelemetry}
        onOpenDiagnostics={onOpenDiagnostics}
        onSelectSection={onSelectSection}
      />
    );
  }

  // 1b. Immersive AI Quiz Arena
  if (section === 'quizzes') {
    return (
      <QuizArenaWorkspace
        uid={uid}
        isAuthenticated={isAuthenticated}
        focusTopic={focusTopic}
        profile={profile}
        telemetry={telemetry}
        onUpdateTelemetry={onUpdateTelemetry}
        onRefreshTelemetry={onRefreshTelemetry}
        onOpenDiagnostics={onOpenDiagnostics}
        onSelectSection={onSelectSection}
      />
    );
  }

  // 1c. Adaptive Practice Arena (Performance-Driven Engine + Visual Mastery Map)
  if (section === 'practice') {
    return (
      <AdaptivePracticeWorkspace
        uid={uid}
        focusTopic={focusTopic}
        telemetry={telemetry}
        onUpdateTelemetry={onUpdateTelemetry}
        onOpenDiagnostics={onOpenDiagnostics}
      />
    );
  }

  // 2a. Intelligent PDF Learning Workspace (3-panel Document Intelligence Platform)
  if (section === 'documents') {
    return (
      <PdfLearningWorkspace
        isAuthenticated={isAuthenticated}
        onUpdateTelemetry={onUpdateTelemetry}
        onRefreshTelemetry={onRefreshTelemetry}
        onOpenDiagnostics={onOpenDiagnostics}
      />
    );
  }

  // 2b. Notes Studio (AI Knowledge Creation & Document Editor)
  if (section === 'notes') {
    return (
      <NotesStudioWorkspace
        uid={uid}
        isAuthenticated={isAuthenticated}
        profile={profile}
        focusTopic={focusTopic}
        telemetry={telemetry}
        onUpdateTelemetry={onUpdateTelemetry}
        onOpenDiagnostics={onOpenDiagnostics}
        onSelectSection={onSelectSection}
      />
    );
  }

  // 2c. AI-Powered Interactive 3D Flashcard Studio (SM-2 Spaced Repetition)
  if (section === 'flashcards') {
    return (
      <FlashcardsWorkspace
        isAuthenticated={isAuthenticated}
        focusTopic={focusTopic}
        profile={profile}
        telemetry={telemetry}
        onUpdateTelemetry={onUpdateTelemetry}
        onRefreshTelemetry={onRefreshTelemetry}
        onOpenDiagnostics={onOpenDiagnostics}
        onSelectSection={onSelectSection}
      />
    );
  }

  // 3. Deep Performance Analytics
  if (section === 'analytics') {
    return (
      <AnalyticsWorkspace
        uid={uid}
        profile={profile}
        telemetry={telemetry}
        onOpenDiagnostics={onOpenDiagnostics}
        onSelectSection={onSelectSection}
      />
    );
  }

  // 4. Learning Workspace / Adaptive Learning / Revision Planner / Achievements / Settings
  return (
    <div className="space-y-6">
      {section === 'workspace' && (
        <GlassCard elevated className="p-6 sm:p-8">
          <div className="flex items-center gap-2.5">
            <BookOpen className="h-5 w-5 text-[#D96846]" />
            <h1 className="font-display text-2xl font-bold text-[#2F3020]">Learning Workspace</h1>
          </div>
          <p className="mt-1 text-sm text-[#636553]">
            Active concept tracks and uploaded study materials synchronized with your profile.
          </p>
          {telemetry.continueLearning.length === 0 ? (
            <div className="mt-6 rounded-2xl border border-dashed border-[#E5E0D8] bg-[#F7F5F1]/75 p-6 text-center text-xs text-[#636553]">
              <p>No active study modules recorded yet.</p>
              <div className="mt-4 flex flex-wrap justify-center gap-2.5">
                <NeonButton size="sm" onClick={() => onSelectSection('documents')}>
                  Upload PDF in My Documents
                </NeonButton>
                <NeonButton size="sm" variant="secondary" onClick={() => onSelectSection('quizzes')}>
                  Take First Quiz
                </NeonButton>
              </div>
            </div>
          ) : (
            <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-3">
              {telemetry.continueLearning.map((mod) => (
                <div
                  key={mod.id}
                  className="flex flex-col justify-between rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-5"
                >
                  <div>
                    <span className="font-mono text-[10px] font-semibold uppercase text-[#D96846]">
                      {mod.subject}
                    </span>
                    <h2 className="mt-2 font-display text-base font-semibold text-[#2F3020]">
                      {mod.title}
                    </h2>
                    <p className="mt-2 font-mono text-xs text-[#636553]">
                      {mod.statusLabel ?? (mod.progress > 0 ? `${mod.progress}% mastery` : 'Ready to study')}
                    </p>
                  </div>
                  <NeonButton
                    size="sm"
                    className="mt-4"
                    onClick={() =>
                      onSelectSection(mod.id.startsWith('doc-') ? 'documents' : 'ai-tutor', mod.title)
                    }
                  >
                    {mod.id.startsWith('doc-') ? 'Open Document' : 'Resume Loop'}
                  </NeonButton>
                </div>
              ))}
            </div>
          )}
        </GlassCard>
      )}

      {section === 'adaptive-learning' && (
        <AdaptiveLearningWorkspace uid={uid} onSelectSection={onSelectSection} />
      )}

      {section === 'adaptive' && (
        <LoopIntelligenceWorkspace
          uid={uid}
          telemetry={telemetry}
          onUpdateTelemetry={onUpdateTelemetry}
          onOpenDiagnostics={onOpenDiagnostics}
          onSelectSection={onSelectSection}
        />
      )}

      {section === 'revision' && (
        <RevisionPlannerWorkspace
          uid={uid}
          profile={profile}
          telemetry={telemetry}
          onUpdateTelemetry={onUpdateTelemetry}
          onOpenDiagnostics={onOpenDiagnostics}
          onSelectSection={onSelectSection}
        />
      )}

      {section === 'achievements' && (
        <AchievementsWorkspace
          uid={uid}
          telemetry={telemetry}
          onSelectSection={onSelectSection}
        />
      )}

      {section === 'settings' && (
        <StudentSettingsWorkspace
          profile={profile}
          isAuthenticated={isAuthenticated}
          onRefreshTelemetry={onRefreshTelemetry}
          onOpenDiagnostics={onOpenDiagnostics}
        />
      )}
    </div>
  );
}
