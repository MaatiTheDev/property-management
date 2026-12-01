import { useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../context/AuthContext';
import { Brand } from '../components/Layout';

export default function Login() {
  const { login } = useAuth();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      await login(fd.get('email'), fd.get('password'));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-screen place-items-center bg-gradient-to-br from-navy-900 to-[#1e4b8f] p-4">
      <form onSubmit={submit} className="grid w-full max-w-sm gap-4 rounded-2xl bg-white p-7 shadow-2xl">
        <div className="pb-2"><Brand dark /></div>
        <label className="flex flex-col gap-1.5 text-sm font-semibold text-slate-700">
          Email<input name="email" type="email" required autoComplete="username" autoFocus className="input" />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-semibold text-slate-700">
          Password<input name="password" type="password" required autoComplete="current-password" className="input" />
        </label>
        <p role="alert" className="min-h-5 text-sm text-red-600">{error}</p>
        <button className="btn btn-primary w-full py-2.5" disabled={busy}>{busy ? 'Signing in...' : 'Sign in'}</button>
        <Link to="/" className="text-center text-sm text-slate-500 hover:text-blue-600">&larr; Back to website</Link>
      </form>
    </div>
  );
}
