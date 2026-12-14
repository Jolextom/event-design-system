"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/app/context/AuthContext";
import { supabase } from "@/lib/supabaseClient";
import { FRESH, afterAttempt, lockSecondsLeft, type Throttle } from "@/lib/loginThrottle";


export default function AuthPage() {
    const { signIn, signUp, user, loading } = useAuth();
    const [isSignUp, setIsSignUp] = useState(false);
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [error, setError] = useState("");
    const [success, setSuccess] = useState("");
    // "Forgot password?" mode, and a small brake after repeated wrong passwords (see lib/loginThrottle.ts)
    const [forgot, setForgot] = useState(false);
    const [sending, setSending] = useState(false);
    const [resendIn, setResendIn] = useState(0);
    const [throttle, setThrottle] = useState<Throttle>(FRESH);
    const [, setClock] = useState(0);

    useEffect(() => {
        if (resendIn <= 0) return;
        const id = setInterval(() => setResendIn((n) => Math.max(0, n - 1)), 1000);
        return () => clearInterval(id);
    }, [resendIn]);
    useEffect(() => {
        if (lockSecondsLeft(throttle) <= 0) return;
        const id = setInterval(() => setClock((n) => n + 1), 1000);
        return () => clearInterval(id);
    }, [throttle]);
    const lockedFor = lockSecondsLeft(throttle);

    const handleForgot = async (e: React.FormEvent) => {
        e.preventDefault();
        if (sending || resendIn > 0 || !email.trim()) return;
        setError("");
        setSuccess("");
        setSending(true);
        try {
            const { error: resetErr } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/auth/reset` });
            if (resetErr && /rate limit|too many|seconds/i.test(resetErr.message)) {
                setError("Too many requests. Please wait a few minutes and try again.");
            } else {
                // The same message whether or not that email has an account, so this form can't be used to find out who does.
                setSuccess("If that email has an account, we've sent a link to reset the password. It can take a minute, and it expires in about an hour. Check your spam folder too.");
                setResendIn(60);
            }
        } catch {
            setError("Couldn't send the email. Check your connection and try again.");
        } finally {
            setSending(false);
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError("");
        setSuccess("");
        if (!isSignUp && lockSecondsLeft(throttle) > 0) return;
        if (isSignUp) {
            const { error } = await signUp(email, password);
            if (error) setError(error.message);
            else setSuccess("Check your email to confirm your account.");
        } else {
            const { error } = await signIn(email, password);
            const next = afterAttempt(throttle, !error);
            setThrottle(next);
            if (error) setError(lockSecondsLeft(next) > 0 ? "Too many wrong tries. Please wait a minute, or use \"Forgot password?\"." : error.message);
            else setSuccess("Logged in!");
        }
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

    if (forgot) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-[var(--color-neutral-50)] px-4">
                <form onSubmit={handleForgot} className="bg-white p-10 rounded-3xl shadow-xl w-full max-w-md space-y-6 border border-[var(--color-neutral-100)]">
                    <div>
                        <h2 className="text-3xl font-black text-center text-[var(--color-primary-700)] tracking-tight">Reset your password</h2>
                        <p className="mt-2 text-center text-sm font-bold text-[var(--color-neutral-400)]">Enter your account email and we&apos;ll send you a link to choose a new password.</p>
                    </div>
                    {error && <div role="alert" className="text-red-500 text-sm text-center font-bold">{error}</div>}
                    {success && <div role="status" className="text-green-600 text-sm text-center font-bold">{success}</div>}
                    <div className="space-y-2">
                        <label htmlFor="reset-email" className="block text-xs font-black uppercase tracking-widest text-[var(--color-neutral-500)] mb-1">Email</label>
                        <input
                            id="reset-email"
                            type="email"
                            autoComplete="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            className="w-full border border-[var(--color-neutral-200)] rounded-xl px-4 py-3 font-bold text-[var(--color-neutral-900)] bg-[var(--color-neutral-0)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-100)] placeholder:text-[var(--color-neutral-300)]"
                            placeholder="you@email.com"
                            required
                        />
                    </div>
                    <button
                        type="submit"
                        disabled={sending || resendIn > 0 || !email.trim()}
                        className="w-full bg-[var(--color-primary-700)] text-white py-4 rounded-2xl font-black text-base shadow-lg shadow-[var(--color-primary-100)] hover:bg-[var(--color-primary-900)] transition-all uppercase tracking-widest disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        {sending ? "Sending..." : resendIn > 0 ? `Send again in ${resendIn}s` : success ? "Send again" : "Send reset link"}
                    </button>
                    <div className="text-center text-xs font-bold text-[var(--color-neutral-500)]">
                        <button type="button" className="text-[var(--color-primary-700)] hover:underline" onClick={() => { setForgot(false); setError(""); setSuccess(""); }}>
                            Back to sign in
                        </button>
                    </div>
                </form>
            </div>
        );
    }

    return (
        <div className="min-h-screen flex items-center justify-center bg-[var(--color-neutral-50)]">
            <form onSubmit={handleSubmit} className="bg-white p-10 rounded-3xl shadow-xl w-full max-w-md space-y-8 border border-[var(--color-neutral-100)]">
                <h2 className="text-3xl font-black text-center mb-2 text-[var(--color-primary-700)] tracking-tight">
                    {isSignUp ? "Create your account" : "Sign in to EventFlow"}
                </h2>
                {error && <div className="text-red-500 text-sm text-center font-bold">{error}</div>}
                {success && <div className="text-green-600 text-sm text-center font-bold">{success}</div>}
                <div className="space-y-2">
                    <label className="block text-xs font-black uppercase tracking-widest text-[var(--color-neutral-500)] mb-1">Email</label>
                    <input
                        type="email"
                        value={email}
                        onChange={e => setEmail(e.target.value)}
                        className="w-full border border-[var(--color-neutral-200)] rounded-xl px-4 py-3 font-bold text-[var(--color-neutral-900)] bg-[var(--color-neutral-0)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-100)] placeholder:text-[var(--color-neutral-300)]"
                        placeholder="you@email.com"
                        required
                    />
                </div>
                <div className="space-y-2">
                    <label className="block text-xs font-black uppercase tracking-widest text-[var(--color-neutral-500)] mb-1">Password</label>
                    <input
                        type="password"
                        value={password}
                        onChange={e => setPassword(e.target.value)}
                        className="w-full border border-[var(--color-neutral-200)] rounded-xl px-4 py-3 font-bold text-[var(--color-neutral-900)] bg-[var(--color-neutral-0)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-100)] placeholder:text-[var(--color-neutral-300)]"
                        placeholder="••••••••"
                        required
                    />
                    {!isSignUp && (
                        <div className="text-right">
                            <button type="button" className="text-xs font-bold text-[var(--color-primary-700)] hover:underline" onClick={() => { setForgot(true); setError(""); setSuccess(""); }}>
                                Forgot password?
                            </button>
                        </div>
                    )}
                </div>
                <button
                    type="submit"
                    className="w-full bg-[var(--color-primary-700)] text-white py-4 rounded-2xl font-black text-base shadow-lg shadow-[var(--color-primary-100)] hover:bg-[var(--color-primary-900)] transition-all uppercase tracking-widest disabled:opacity-50 disabled:cursor-not-allowed"
                    disabled={loading || (!isSignUp && lockedFor > 0)}
                >
                    {loading ? "Loading..." : !isSignUp && lockedFor > 0 ? `Try again in ${lockedFor}s` : isSignUp ? "Sign Up" : "Sign In"}
                </button>
                <div className="text-center text-xs font-bold text-[var(--color-neutral-500)]">
                    {isSignUp ? (
                        <>
                            Already have an account?{' '}
                            <button type="button" className="text-[var(--color-primary-700)] hover:underline" onClick={() => setIsSignUp(false)}>
                                Sign In
                            </button>
                        </>
                    ) : (
                        <>
                            Don&apos;t have an account?{' '}
                            <button type="button" className="text-[var(--color-primary-700)] hover:underline" onClick={() => setIsSignUp(true)}>
                                Sign Up
                            </button>
                        </>
                    )}
                </div>
            </form>
        </div>
    );
}
