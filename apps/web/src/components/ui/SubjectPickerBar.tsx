import { BookOpen, Plus, Upload } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useAuth } from '../../context/AuthContext';
import { addStudentSubject } from '../../lib/studentSubjects';

interface SubjectPickerBarProps {
  subjects: string[];
  selectedSubject: string;
  onSelectSubject: (subject: string) => void;
  onUploadMaterial?: () => void;
  onSubjectAdded?: (subject: string) => void;
  compact?: boolean;
}

/**
 * Reusable synchronized Subject selector bar in Dark Glassmorphism styling
 * with empty state ("No subjects added yet."), Add Subject persistence, and Upload Material link.
 */
export function SubjectPickerBar({
  subjects,
  selectedSubject,
  onSelectSubject,
  onUploadMaterial,
  onSubjectAdded,
  compact = false,
}: SubjectPickerBarProps) {
  const { profile, setProfileLocal, refreshProfile } = useAuth();
  const [adding, setAdding] = useState(false);
  const [newSubject, setNewSubject] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleAddSubmit(event: FormEvent) {
    event.preventDefault();
    const cleaned = newSubject.trim();
    if (!cleaned || !profile) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await addStudentSubject(profile, cleaned);
      setProfileLocal(updated);
      void refreshProfile();
      onSelectSubject(cleaned);
      onSubjectAdded?.(cleaned);
      setNewSubject('');
      setAdding(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save subject.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {subjects.length === 0 ? (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/80 px-3 py-2 text-xs text-[#636553]">
              <BookOpen className="h-3.5 w-3.5 text-[#D96846]" />
              <span>No subjects added yet.</span>
            </div>
          ) : (
            <select
              value={selectedSubject}
              onChange={(e) => onSelectSubject(e.target.value)}
              aria-label="Select Subject"
              className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/95 px-3 py-2 text-xs font-medium text-[#2F3020] outline-none transition-colors focus:border-[#D96846]"
            >
              {subjects.map((subj) => (
                <option key={subj} value={subj}>
                  {subj}
                </option>
              ))}
            </select>
          )}

          {profile && !adding && (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="inline-flex items-center gap-1 rounded-xl border border-[#D96846]/40 bg-[#D96846]/15 px-2.5 py-2 text-xs font-medium text-[#C6B3FF] transition-colors hover:border-[#D96846]/60 hover:text-[#2F3020] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Subject</span>
            </button>
          )}

          {onUploadMaterial && subjects.length === 0 && (
            <button
              type="button"
              onClick={onUploadMaterial}
              className="inline-flex items-center gap-1 rounded-xl border border-[#D96846]/40 bg-[#D96846]/12 px-2.5 py-2 text-xs font-medium text-[#D96846] transition-colors hover:bg-[#D96846]/20 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{compact ? 'Upload PDF' : 'Upload Study Material'}</span>
            </button>
          )}
        </div>
      </div>

      {adding && (
        <form onSubmit={handleAddSubmit} className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={newSubject}
            onChange={(e) => setNewSubject(e.target.value)}
            placeholder="e.g., Automata Theory, DBMS..."
            className="min-w-[200px] flex-1 rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/90 px-3 py-1.5 text-xs text-[#2F3020] placeholder:text-[#636553]/60 outline-none focus:border-[#D96846]"
          />
          <button
            type="submit"
            disabled={saving || !newSubject.trim()}
            className="rounded-xl bg-gradient-to-r from-[#D96846] to-[#596235] px-3 py-1.5 text-xs font-semibold text-white transition-opacity disabled:opacity-50 cursor-pointer"
          >
            {saving ? 'Saving...' : 'Save'}
          </button>
          <button
            type="button"
            onClick={() => {
              setAdding(false);
              setError(null);
            }}
            className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/80 px-2.5 py-1.5 text-xs text-[#636553] hover:text-[#2F3020] cursor-pointer"
          >
            Cancel
          </button>
          {error && <span className="text-[11px] text-[#B91C1C]">{error}</span>}
        </form>
      )}
    </div>
  );
}
