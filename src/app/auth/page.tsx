"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/app/context/AuthContext";
import { FRESH, afterAttempt, lockSecondsLeft, type Throttle } from "@/lib/loginThrottle";

/**
 * Organiser sign-in. There is deliberately no "Create account" and no "Forgot password" here: accounts are added by the
 * owner in Supabase (Authentication -> Users), and a lost password is reset by the owner there too (see OPERATIONS.md).
 * Attendees never sign in; registration and payment don't use this page.
 */
export default function AuthPage() {
    const { signIn, user, loading } = useAuth();
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [error, setError] = useState("");
    const [success, setSuccess] = useState("");
    // A small brake after repeated wrong passwords (see lib/loginThrottle.ts)
    const [throttle, setThrottle] = useState<Throttle>(FRESH);
    const [, setClock] = useState(0);

    useEffect(() => {
        if (lockSecondsLeft(throttle) <= 0) return;
        const id = setInterval(() => setClock((n) => n + 1), 1000);
        return () => clearInterval(id);
    }, [throttle]);
    const lockedFor = lockSecondsLeft(throttle);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError("");
        setSuccess("");
        if (lockSecondsLeft(throttle) > 0) return;
        const { error } = await signIn(email, password);
        const next = afterAttempt(throttle, !error);
        setThrottle(next);
        if (error) setError(lockSecondsLeft(next) > 0 ? "Too many wrong tries. Please wait a minute and try again." : error.message);
        else setSuccess("Logged in!");
    };

    if (user) {
        // Redirect to a static dashboard or home page (customize as needed)
        if (typeof window !== 'undefined') {
            window.location.href = "/events/dashboard";
        }
        return (
            <div className="min-h-screen flex items-center justify-center">
                <div className="bg-white p-8 rounded-3xl shadow-xl text-center space-y-4 border border-[var(--color-neutral-100)] max-w-md w-full">
                    <h2 className="text-3xl font-black text-[var(--color-primary-700)] tracking-tight mb-2">Welcome!</h2>
                    <p className="text-[var(--color-neutral-600)] text-base font-semibold">You are logged in.</p>
                    <div className="flex justify-center mt-6">
                        <span className="inline-block bg-[var(--color-primary-600)] text-white px-6 py-3 rounded-2xl font-bold shadow-lg shadow-[var(--color-primary-100)]">Redirecting...</span>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen flex items-center justify-center bg-[var(--color-neutral-50)] px-4">
            <form onSubmit={handleSubmit} className="bg-white p-10 rounded-3xl shadow-xl w-full max-w-md space-y-8 border border-[var(--color-neutral-100)]">
                <h2 className="text-3xl font-black text-center mb-2 text-[var(--color-primary-700)] tracking-tight">Sign in to EventFlow</h2>
                {error && <div role="alert" className="text-red-500 text-sm text-center font-bold">{error}</div>}
                {success && <div className="text-green-600 text-sm text-center font-bold">{success}</div>}
                <div className="space-y-2">
                    <label htmlFor="signin-email" className="block text-xs font-black uppercase tracking-widest text-[var(--color-neutral-500)] mb-1">Email</label>
                    <input
                        id="signin-email"
                        type="email"
                        autoComplete="username"
                        value={email}
                        onChange={e => setEmail(e.target.value)}
                        className="w-full border border-[var(--color-neutral-200)] rounded-xl px-4 py-3 font-bold text-[var(--color-neutral-900)] bg-[var(--color-neutral-0)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-100)] placeholder:text-[var(--color-neutral-300)]"
                        placeholder="you@email.com"
                        required
                    />
                </div>
                <div className="space-y-2">
                    <label htmlFor="signin-password" className="block text-xs font-black uppercase tracking-widest text-[var(--color-neutral-500)] mb-1">Password</label>
                    <input
                        id="signin-password"
                        type="password"
                        autoComplete="current-password"
                        value={password}
                        onChange={e => setPassword(e.target.value)}
                        className="w-full border border-[var(--color-neutral-200)] rounded-xl px-4 py-3 font-bold text-[var(--color-neutral-900)] bg-[var(--color-neutral-0)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-100)] placeholder:text-[var(--color-neutral-300)]"
                        placeholder="••••••••"
                        required
                    />
                </div>
                <button
                    type="submit"
                    className="w-full bg-[var(--color-primary-700)] text-white py-4 rounded-2xl font-black text-base shadow-lg shadow-[var(--color-primary-100)] hover:bg-[var(--color-primary-900)] transition-all uppercase tracking-widest disabled:opacity-50 disabled:cursor-not-allowed"
                    disabled={loading || lockedFor > 0}
                >
                    {loading ? "Loading..." : lockedFor > 0 ? `Try again in ${lockedFor}s` : "Sign In"}
                </button>
            </form>
        </div>
    );
}
