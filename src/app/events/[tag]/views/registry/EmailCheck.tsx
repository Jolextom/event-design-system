"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Copy, Loader2, Mail, RefreshCw, Send, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { getAccessToken } from "@/lib/accessToken";
import { fixGuestEmailAction, listEmailIssuesAction } from "../../../dashboard/actions";
import type { EmailIssue, IssueKind } from "@/lib/emailIssues";

/**
 * "Email check": the guests who probably never got their ticket (the address bounced, the send failed,
 * or it's clearly mistyped like gnail.com), with the fix right on the row:
 * correct the address -> the ticket is sent again to the new one.
 */

const KIND: Record<IssueKind, { label: string; chip: string }> = {
    bounced: { label: "Bounced", chip: "bg-red-50 text-red-600 border-red-100" },
    invalid: { label: "Invalid address", chip: "bg-red-50 text-red-600 border-red-100" },
    failed: { label: "Send failed", chip: "bg-orange-50 text-orange-600 border-orange-100" },
    typo: { label: "Possible typo", chip: "bg-amber-50 text-amber-700 border-amber-100" },
    no_record: { label: "No email on record", chip: "bg-gray-100 text-gray-600 border-gray-200" },
};

type Loaded = { issues: EmailIssue[]; guestCount: number; trackingWorking: boolean };

const dismissKey = (eventId: string) => `emailCheckDismissed:${eventId}`;
const readDismissed = (eventId: string): string[] => {
    try { return JSON.parse(window.localStorage.getItem(dismissKey(eventId)) || "[]"); } catch { return []; }
};
const writeDismissed = (eventId: string, list: string[]) => {
    try { window.localStorage.setItem(dismissKey(eventId), JSON.stringify(list)); } catch { /* private mode: dismissal just won't stick */ }
};

export function EmailCheck({ eventId, refreshKey, onChanged }: { eventId: string | null; refreshKey?: unknown; onChanged?: () => void }) {
    const [data, setData] = useState<Loaded | null>(null);
    const [loading, setLoading] = useState(false);
    const [open, setOpen] = useState(false);
    const [drafts, setDrafts] = useState<Record<string, string>>({});
    const [busy, setBusy] = useState<string | null>(null);
    const [rowError, setRowError] = useState<Record<string, string>>({});
    const [notice, setNotice] = useState<string | null>(null);
    const [dismissed, setDismissed] = useState<string[]>([]);
    const [copied, setCopied] = useState(false);

    const load = useCallback(async () => {
        if (!eventId) return;
        setLoading(true);
        try {
            const res = await listEmailIssuesAction({ accessToken: await getAccessToken(), eventId });
            if (res.ok) setData({ issues: res.issues, guestCount: res.guestCount, trackingWorking: res.trackingWorking });
        } catch (err) {
            console.error("Email check failed:", err); // never get in the organiser's way
        } finally {
            setLoading(false);
        }
    }, [eventId]);

    useEffect(() => { void load(); }, [load, refreshKey]);
    useEffect(() => { if (eventId) setDismissed(readDismissed(eventId)); }, [eventId]);

    if (!eventId || !data) return null;

    const issues = data.issues.filter((i) => !dismissed.includes(`${i.attendeeId}:${i.email}`));
    const webhookUrl = typeof window !== "undefined" ? `${window.location.origin}/api/webhooks/resend` : "/api/webhooks/resend";

    const submit = async (issue: EmailIssue) => {
        const email = (drafts[issue.attendeeId] ?? issue.suggestion ?? issue.email).trim();
        setBusy(issue.attendeeId);
        setRowError((r) => ({ ...r, [issue.attendeeId]: "" }));
        try {
            const res = await fixGuestEmailAction({ accessToken: await getAccessToken(), eventId, attendeeId: issue.attendeeId, email, resend: true });
            if (!res.ok) {
                setRowError((r) => ({ ...r, [issue.attendeeId]: res.error }));
                return;
            }
            if (res.sent) {
                setNotice(`Ticket sent to ${email.toLowerCase()} for ${issue.name}.`);
            } else if (res.note) {
                setRowError((r) => ({ ...r, [issue.attendeeId]: res.note! }));
            }
            onChanged?.();
            await load();
        } catch (err) {
            setRowError((r) => ({ ...r, [issue.attendeeId]: err instanceof Error ? err.message : "Something went wrong. Please try again." }));
        } finally {
            setBusy(null);
        }
    };

    const dismiss = (issue: EmailIssue) => {
        const next = [...dismissed, `${issue.attendeeId}:${issue.email}`];
        setDismissed(next);
        writeDismissed(eventId, next);
    };

    // --- the slim bar in the registry ---
    const bar =
        issues.length > 0 ? (
            <button
                type="button"
                onClick={() => { setNotice(null); setOpen(true); }}
                className="flex w-full items-center gap-3 border-b border-amber-200 bg-amber-50 px-6 py-3 text-left text-amber-900 hover:bg-amber-100/70 transition-colors"
            >
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span className="flex-1 text-xs font-bold">
                    {issues.length} guest{issues.length === 1 ? "" : "s"} may not have received their ticket email
                </span>
                <span className="text-[10px] font-black uppercase tracking-widest">Review &amp; fix</span>
            </button>
        ) : !data.trackingWorking && data.guestCount > 0 ? (
            <button
                type="button"
                onClick={() => { setNotice(null); setOpen(true); }}
                className="flex w-full items-center gap-3 border-b border-gray-200 bg-gray-50 px-6 py-2.5 text-left text-gray-600 hover:bg-gray-100 transition-colors"
            >
                <Mail className="h-4 w-4 shrink-0" />
                <span className="flex-1 text-xs font-bold">Bounced emails can&apos;t be detected yet: one setting to switch on</span>
                <span className="text-[10px] font-black uppercase tracking-widest">Set up</span>
            </button>
        ) : (
            <button
                type="button"
                onClick={() => { setNotice(null); setOpen(true); }}
                className="flex w-full items-center gap-2 border-b border-gray-100 bg-white px-6 py-2 text-left text-gray-400 hover:text-gray-600 transition-colors"
            >
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                <span className="text-[11px] font-bold">No email problems found</span>
            </button>
        );

    return (
        <>
            {bar}
            {open && (
                <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm" onClick={() => setOpen(false)}>
                    <div
                        className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
                        onClick={(e) => e.stopPropagation()}
                        role="dialog"
                        aria-label="Email check"
                    >
                        <div className="flex items-start justify-between gap-4 border-b border-gray-100 p-6">
                            <div>
                                <h3 className="text-lg font-black tracking-tight text-gray-900">Email check</h3>
                                <p className="mt-1 text-xs font-medium text-gray-500">
                                    Guests whose ticket probably didn&apos;t arrive. Correct the address and we send the ticket again.
                                </p>
                            </div>
                            <div className="flex items-center gap-1">
                                <button type="button" onClick={() => void load()} disabled={loading} className="rounded-xl p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-900" title="Check again">
                                    <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
                                </button>
                                <button type="button" onClick={() => setOpen(false)} className="rounded-xl p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-900" aria-label="Close">
                                    <X className="h-5 w-5" />
                                </button>
                            </div>
                        </div>

                        <div className="space-y-4 overflow-y-auto p-6">
                            {notice && (
                                <div className="flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-sm font-bold text-emerald-700">
                                    <CheckCircle2 className="h-4 w-4 shrink-0" /> {notice}
                                </div>
                            )}

                            {!data.trackingWorking && (
                                <div className="rounded-xl border border-gray-200 bg-gray-50 p-4 text-xs leading-relaxed text-gray-600">
                                    <p className="font-black text-gray-900">Switch on bounce detection (one time)</p>
                                    <p className="mt-1">
                                        Right now we can only spot addresses that are clearly wrong. To also catch emails the provider rejected: in{" "}
                                        <strong>Resend → Webhooks → Add endpoint</strong>, paste this link and tick <strong>email.delivered</strong>,{" "}
                                        <strong>email.bounced</strong> and <strong>email.complained</strong>.
                                    </p>
                                    <div className="mt-2 flex items-center gap-2">
                                        <code className="flex-1 break-all rounded-lg bg-white px-3 py-2 text-[11px] text-gray-800 border border-gray-200">{webhookUrl}</code>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                void navigator.clipboard?.writeText(webhookUrl).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
                                            }}
                                            className="inline-flex items-center gap-1 rounded-lg bg-gray-900 px-3 py-2 text-[10px] font-black uppercase tracking-widest text-white"
                                        >
                                            <Copy className="h-3 w-3" /> {copied ? "Copied" : "Copy"}
                                        </button>
                                    </div>
                                    <p className="mt-2 text-gray-500">This only affects reporting. Registration and payment are not touched.</p>
                                </div>
                            )}

                            {issues.length === 0 ? (
                                <div className="rounded-xl border border-gray-100 py-10 text-center">
                                    <CheckCircle2 className="mx-auto mb-2 h-8 w-8 text-emerald-500" />
                                    <p className="text-sm font-black text-gray-900">No email problems found</p>
                                    <p className="mt-1 text-xs text-gray-500">Checked {data.guestCount} guest{data.guestCount === 1 ? "" : "s"}.</p>
                                </div>
                            ) : (
                                issues.map((issue) => {
                                    const draft = drafts[issue.attendeeId] ?? issue.suggestion ?? issue.email;
                                    const changed = draft.trim().toLowerCase() !== issue.email.trim().toLowerCase();
                                    const kind = KIND[issue.kind];
                                    const err = rowError[issue.attendeeId];
                                    return (
                                        <div key={issue.attendeeId} className="rounded-2xl border border-gray-100 p-4" data-testid="email-issue">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <p className="text-sm font-black text-gray-900">{issue.name}</p>
                                                {issue.ticket && <span className="text-[11px] font-bold text-gray-400">{issue.ticket}</span>}
                                                <span className={cn("ml-auto rounded-full border px-2 py-0.5 text-[9px] font-black uppercase tracking-wider", kind.chip)}>{kind.label}</span>
                                            </div>
                                            <p className="mt-1 text-xs text-gray-500">{issue.detail}</p>
                                            <p className="mt-1 break-all text-[11px] font-bold text-gray-400">Saved as: {issue.email}</p>

                                            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                                                <input
                                                    type="email"
                                                    value={draft}
                                                    onChange={(e) => setDrafts((d) => ({ ...d, [issue.attendeeId]: e.target.value }))}
                                                    className="min-w-0 flex-1 rounded-xl border border-gray-200 bg-gray-50 px-4 py-2.5 text-sm font-bold text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-gray-900"
                                                    aria-label={`Email for ${issue.name}`}
                                                />
                                                <button
                                                    type="button"
                                                    disabled={busy === issue.attendeeId || !draft.trim()}
                                                    onClick={() => void submit(issue)}
                                                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-gray-900 px-4 py-2.5 text-xs font-black uppercase tracking-widest text-white hover:bg-black disabled:opacity-50"
                                                >
                                                    {busy === issue.attendeeId ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                                                    {changed ? "Save & send ticket" : "Resend ticket"}
                                                </button>
                                            </div>
                                            {(issue.kind === "typo" || issue.kind === "no_record") && (
                                                <button type="button" onClick={() => dismiss(issue)} className="mt-2 text-[11px] font-bold text-gray-400 underline hover:text-gray-700">
                                                    This one is fine, hide it
                                                </button>
                                            )}
                                            {err && <p className="mt-2 rounded-lg bg-red-50 p-2 text-xs font-bold text-red-600">{err}</p>}
                                        </div>
                                    );
                                })
                            )}
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}
