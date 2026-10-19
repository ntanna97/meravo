import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in · Meravo" };

export default function LoginPage() {
  return (
    <main className="mx-auto w-full max-w-sm flex-1 px-6 py-24">
      <h1 className="text-3xl font-semibold tracking-tight">Sign in to Meravo</h1>
      <p className="mt-2 opacity-70">No password needed. We&apos;ll email you a link.</p>
      <LoginForm />
    </main>
  );
}
