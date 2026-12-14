"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { Input } from "@/app/components/ui/Input";
import { supabase } from "@/lib/supabaseClient";
import { checkNewPassword, passwordStrength, MIN_PASSWORD_LENGTH } from "@/lib/passwordRules";
import { cn } from "@/lib/utils";

const METER = ["bg-red-400", "bg-amber-400", "bg-lime-500", "bg-green-600"];

/**
 * Where the "reset your password" email link lands. The link signs the person into a short-lived "recovery" session; this
 * page lets them choose a new password and then signs every other device out. It only opens for a genuine recovery link:
 * someone who is just signed in and types this address gets "not valid" (they should use Change password, which asks for
 * the current password first).
 */
export default function ResetPasswordPage() {
    const [ready, setReady] = useState(false);
    const [checking, setChecking] = useState(true);
    const [email, setEmail] = useState<string | null>(null);
    const [next, setNext] = useState("");
    const [confirm, setConfirm] = useState("");
    const [show, setShow] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [done, setDone] = useState(false);

    useEffect(() => {
        // Read the link's own wording before the Supabase client tidies the address bar.
        const hash = window.location.hash;
        const isRecoveryLink = /type=recovery/.test(hash);
        const linkProblem = /error_code=|error=access_denied/.test(hash);
        let cancelled = false;

        const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
            if (event === "PASSWORD_RECOVERY" && !cancelled) {
                setEmail(session?.user?.email ?? null);
                setReady(true);
                setChecking(false);
            }
        });

        if (!isRecoveryLink || linkProblem) {
            setChecking(false);
        } else {
            // The client signs in from the link a moment after the page opens; wait for it (up to ~8s).
            let tries = 0;
            const poll = setInterval(async () => {
                tries++;
                const { data } = await supabase.auth.getSession();
                if (cancelled) return clearInterval(poll);
                if (data.session) {
                    setEmail(data.session.user.email ?? null);
                    setReady(true);
                    setChecking(false);
                    clearInterval(poll);
                } else if (tries >= 16) {
                    setChecking(false);
                    clearInterval(poll);
                }
            }, 500);
            return () => { cancelled = true; clearInterval(poll); sub.subscription.unsubscribe(); };
        }
        return () => { cancelled = true; sub.subscription.unsubscribe(); };
    }, []);

    const check = useMemo(() => checkNewPassword({ current: "", next, confirm, email, requireCurrent: false }), [next, confirm, email]);
    const strength = useMemo(() => passwordStrength(next), [next]);
    const fieldType = show ? "text" : "password";
    useEffect(() => { setError(null); }, [next, confirm]);

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!check.ok || busy) return;
        setBusy(true);
        setError(null);
        try {
            const { error: updateErr } = await supabase.auth.updateUser({ password: next });
            if (updateErr) {
                setError(
                    /same|different/i.test(updateErr.message)
                        ? "Choose a password you haven't used for this account before."
                        : /session|expired|not authenticated/i.test(updateErr.message)
                            ? "This link has expired. Go back to sign in and request a new one."
                            : updateErr.message || "Couldn't change the password. Please try again."
                );
                return;
            }
            // Anyone who was signed in with the old password is logged out; this device stays signed in.
            await supabase.auth.signOut({ scope: "others" });
            setNext("");
            setConfirm("");
            setDone(true);
            setTimeout(() => { window.location.href = "/events/dashboard"; }, 2500);
        } catch {
            setError("Something went wrong. Please check your connection and try again.");
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="min-h-screen bg-[var(--color-neutral-50)] flex flex-col items-center justify-center py-16 px-4">
            <div className="w-full max-w-lg bg-white border border-[var(--color-neutral-100)] rounded-3xl shadow-lg p-8 space-y-6">
                {checking ? (
                    <p className="text-center text-sm font-bold text-[var(--color-neutral-400)]">Checking your link…</p>
                ) : !ready ? (
                    <div className="space-y-4 text-center">
                        <AlertCircle className="mx-auto h-8 w-8 text-red-500" />
                        <h1 className="text-xl font-black text-[var(--color-primary-700)]">This link isn&apos;t valid</h1>
                        <p className="text-sm font-bold text-[var(--color-neutral-500)]">It may have expired (links last about an hour) or already been used. Request a new one from the sign-in page.</p>
                        <Link href="/auth" className="inline-block rounded-2xl bg-[var(--color-primary-700)] px-6 py-3 text-sm font-black uppercase tracking-widest text-white">Back to sign in</Link>
                    </div>
                ) : done ? (
                    <div role="status" className="flex items-start gap-3 rounded-2xl border border-green-200 bg-green-50 p-4 text-sm font-bold text-green-800">
                        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
                        <span>Password changed. You were signed out of every other device. Taking you to your dashboard…</span>
                    </div>
                ) : (
                    <form onSubmit={submit} className="space-y-6">
                        <div>
                            <h1 className="text-2xl font-black text-[var(--color-primary-700)]">Choose a new password</h1>
                            {email && <p className="mt-1 text-sm font-bold text-[var(--color-neutral-400)]">{email}</p>}
                        </div>
                        {error && (
                            <div role="alert" className="flex items-start gap-3 rounded-2xl border border-red-100 bg-red-50 p-4">
                                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-500" />
                                <p className="text-sm font-bold text-red-600">{error}</p>
                            </div>
                        )}
                        <div className="space-y-2">
                            <Input
                                id="new-password"
                                label="New password"
                                type={fieldType}
                                autoComplete="new-password"
                                hint={`At least ${MIN_PASSWORD_LENGTH} characters. A few unrelated words works well.`}
                                value={next}
                                onChange={(e) => setNext(e.target.value)}
                            />
                            {next.length > 0 && (
                                <div className="flex items-center gap-3" aria-live="polite">
                                    <div className="flex flex-1 gap-1">
                                        {[0, 1, 2, 3].map((i) => (
                                            <span key={i} className={cn("h-1.5 flex-1 rounded-full", i <= strength.score ? METER[strength.score] : "bg-gray-200")} />
                                        ))}
                                    </div>
                                    <span className="text-[11px] font-black uppercase tracking-widest text-[var(--color-neutral-500)]">{strength.label}</span>
                                </div>
                            )}
                        </div>
                        <Input id="confirm-password" label="Confirm new password" type={fieldType} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
                        {check.problems.length > 0 && (
                            <ul className="space-y-1 text-sm font-bold text-red-600" aria-label="Password problems">
                                {check.problems.map((p) => <li key={p}>{p}</li>)}
                            </ul>
                        )}
                        <label className="flex cursor-pointer items-center gap-3 text-sm font-bold text-[var(--color-neutral-700)]">
                            <input type="checkbox" className="h-4 w-4" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show passwords
                        </label>
                        <button
                            type="submit"
                            disabled={!check.ok || busy}
                            className="w-full rounded-2xl bg-[var(--color-primary-700)] py-4 text-base font-black uppercase tracking-widest text-white shadow-lg shadow-[var(--color-primary-100)] transition-all hover:bg-[var(--color-primary-900)] disabled:cursor-not-allowed disabled:opacity-50"
                        >
                            {busy ? "Saving…" : "Set new password"}
                        </button>
                    </form>
                )}
            </div>
        </div>
    );
}
