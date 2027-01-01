import { useState, type FormEvent } from 'react';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Input } from '@openai/apps-sdk-ui/components/Input';

export async function errorText(res: Response) {
  return ((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? 'Something went wrong. Please try again.';
}

/** `path` is where the password goes; its cookie is then sent along by the browser. */
export function Login({ title, text, path, onDone }: { title: string; text: string; path: string; onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    let error: string | null;
    try {
      const res = await fetch(path, { method: 'POST', body: JSON.stringify({ password }) });
      error = res.ok ? null : await errorText(res);
    } catch { error = 'Can’t reach the server. Check your connection.'; }
    setBusy(false);
    setProblem(error);
    if (!error) onDone();
  };
  return (
    <main className="min-h-dvh grid place-content-center justify-items-center px-5">
      <form onSubmit={submit} className="w-[min(100vw-40px,340px)] grid gap-4">
        <div>
          <h1 className="heading-lg text-balance break-words">{title}</h1>
          <p className="text-secondary mt-1 text-pretty">{text}</p>
        </div>
        <div>
          <label htmlFor="password" className="block text-sm font-medium mb-1.5">Password</label>
          <Input id="password" type="password" size="3xl" autoComplete="current-password" autoFocus required invalid={!!problem}
            aria-describedby={problem ? 'problem' : undefined} value={password} onChange={(e) => setPassword(e.target.value)} />
          {problem && <p id="problem" role="alert" className="text-sm text-danger mt-1.5">{problem}</p>}
        </div>
        <Button type="submit" color="primary" size="3xl" block loading={busy}>Log in</Button>
      </form>
    </main>
  );
}
