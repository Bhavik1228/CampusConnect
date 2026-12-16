import { useState, type FormEvent } from 'react';
import { KeyRound } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { ErrorState } from '../components/Feedback';
import { useAuth } from '../contexts/AuthContext';
import { requireSupabase } from '../lib/supabase';

export function TemporaryPasswordChangePage() {
  const { activeMembership, refreshMemberships, user } = useAuth();
  const isTeacher = activeMembership?.role === 'teacher';
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password !== confirmation) {
      setError('Enter the same new password in both fields.');
      return;
    }
    if (!activeMembership?.school_id) {
      setError('No active school is selected.');
      return;
    }
    if (password.length < 12) {
      setError('Use a new password with at least 12 characters.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const { data, error: invokeError } = await requireSupabase().functions.invoke(
        isTeacher ? 'teacher-temporary-password-change' : 'student-temporary-password-change',
        {
        body: {
          schoolId: activeMembership.school_id,
          newPassword: password,
        },
        },
      );
      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);
      if (!data?.changed) throw new Error('The password change could not be confirmed.');

      if (!user?.email) {
        await requireSupabase().auth.signOut({ scope: 'local' });
        navigate('/login', { replace: true, state: { passwordChangeComplete: true } });
        return;
      }

      const { error: signInError } = await requireSupabase().auth.signInWithPassword({
        email: user.email,
        password,
      });
      if (signInError) {
        await requireSupabase().auth.signOut({ scope: 'local' });
        navigate('/login', { replace: true, state: { passwordChangeComplete: true } });
        return;
      }

      await refreshMemberships();
      navigate('/dashboard', { replace: true });
    } catch (changeError) {
      setError(changeError instanceof Error ? changeError.message : 'The password could not be changed.');
    } finally {
      setSaving(false);
    }
  }

  return <main className="config-page">
    <section className="config-card">
      <span className="brand-mark"><KeyRound size={22} /></span>
      <span className="eyebrow">One-time security step</span>
      <h1>Change your temporary password</h1>
      <p>Choose a new password before using the {isTeacher ? 'Teacher' : 'Student'} Portal. The temporary password cannot continue to grant access.</p>
      {error && <ErrorState message={error} />}
      <form className="settings-fields settings-fields-spaced" onSubmit={(event) => void changePassword(event)}>
        <label className="field"><span>New password</span>
          <input type="password" minLength={12} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
        </label>
        <label className="field"><span>Confirm new password</span>
          <input type="password" minLength={12} autoComplete="new-password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} required />
        </label>
        <button className="button button-primary" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Change password and continue'}</button>
      </form>
      <small>This screen cannot be bypassed until the password change is confirmed by the server.</small>
    </section>
  </main>;
}
