"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Check, Copy, Link2, Loader2, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { getAccessToken } from "@/lib/accessToken";
import { createTicketCodesAction, deleteTicketCodeAction, listTicketCodesAction, type TicketCodeListItem, type TicketCodesResponse } from "../../dashboard/actions";
import type { Pass } from "../types";

/** Ticket codes: make a batch (free tickets, or 50% off) for a ticket, hand one to each person, see which have been used. */
export function TicketCodesPanel({ eventId, eventTag, passes }: { eventId: string | null; eventTag: string | null; passes: Pass[] }) {
    const [codes, setCodes] = useState<TicketCodeListItem[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [sql, setSql] = useState<string | null>(null);
    const [passId, setPassId] = useState("");
    const [kind, setKind] = useState<"free" | "half">("free");
    const [count, setCount] = useState("6");
    const [note, setNote] = useState("");
    const [busy, setBusy] = useState(false);
    const [copied, setCopied] = useState<string | null>(null);

    useEffect(() => {
        if (!passId && passes.length > 0) setPassId(passes[0].id);
    }, [passes, passId]);

    const apply = (r: TicketCodesResponse) => {
        if (r.ok) { setCodes(r.codes); setError(null); setSql(null); }
        else { setError(r.error); setSql(r.sql ?? null); if (r.sql) setCodes([]); }
    };

    /** A failed request (offline, or this page is from an older version of the site) must show a message, not spin forever. */
    const failed = useCallback((err: unknown) => {
        console.error("ticket codes request failed:", err);
        setError("Couldn't reach the server. If you just updated the site, reload this page (Ctrl+Shift+R) and try again.");
        setCodes((c) => c ?? []);
    }, []);

    const load = useCallback(async () => {
        if (!eventId) return;
        try { apply(await listTicketCodesAction({ accessToken: await getAccessToken(), eventId })); }
        catch (err) { failed(err); }
    }, [eventId, failed]);
    useEffect(() => { load(); }, [load]);

    const create = async () => {
        if (!eventId || !passId) return;
        setBusy(true);
        try {
            apply(await createTicketCodesAction({ accessToken: await getAccessToken(), eventId, passId, count: Number(count), note, discountPercent: kind === "half" ? 50 : null }));
            setNote("");
        } catch (err) {
            failed(err);
        } finally {
            setBusy(false);
        }
    };
    const remove = async (id: string) => {
        if (!eventId || !window.confirm("Delete this code? Anyone holding it won't be able to use it.")) return;
        try { apply(await deleteTicketCodeAction({ accessToken: await getAccessToken(), eventId, codeId: id })); }
        catch (err) { failed(err); }
    };
    const copy = async (key: string, text: string) => {
        try { await navigator.clipboard.writeText(text); } catch { window.prompt("Copy this:", text); }
        setCopied(key);
        setTimeout(() => setCopied(null), 1500);
    };
    const linkFor = (c: TicketCodeListItem) => `${window.location.origin}/${eventTag}?code=${c.code}`;

    const input = "w-full rounded-xl border border-gray-100 bg-gray-50 px-4 py-3 text-sm font-bold text-gray-900 focus:outline-none focus:ring-2 focus:ring-[var(--brand-blue)]/20";
    const unusedCodes = (codes ?? []).filter((c) => c.state === "available");
    const unused = unusedCodes.length;
    // Only the codes still unused, one per line, oldest first (the list on screen is newest first).
    const unusedOldestFirst = [...unusedCodes].reverse();

    return (
        <div className="space-y-6">
            <div className="rounded-[24px] border border-gray-100 bg-white p-6 space-y-4">
                <div>
                    <h3 className="text-base font-black text-gray-900">Ticket codes</h3>
                    <p className="mt-1 text-xs font-bold text-gray-400">
                        Make codes for people you give a free ticket, or 50% off, to. Each code works once: the person enters it (or opens its link) on your event page and gets the free or half-price ticket, then the code is used up.
                    </p>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_130px_90px_1fr_auto]">
                    <select value={passId} onChange={(e) => setPassId(e.target.value)} className={input} aria-label="Ticket">
                        {passes.map((p) => <option key={p.id} value={p.id}>{p.title}{p.is_hidden ? " (private)" : ""}</option>)}
                    </select>
                    <select value={kind} onChange={(e) => setKind(e.target.value as "free" | "half")} className={input} aria-label="What the code gives">
                        <option value="free">Free ticket</option>
                        <option value="half">50% off</option>
                    </select>
                    <input value={count} onChange={(e) => setCount(e.target.value)} type="number" min={1} max={100} className={input} aria-label="How many codes" />
                    <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Label, e.g. Orientation (optional)" maxLength={80} className={input} />
                    <button onClick={create} disabled={busy || !passId || passes.length === 0} className="rounded-xl bg-gray-900 px-5 py-3 text-xs font-black uppercase tracking-wider text-white disabled:opacity-40">
                        {busy ? "Creating…" : "Create codes"}
                    </button>
                </div>
                {passes.length === 0 && <p className="text-xs font-bold text-amber-600">Create a ticket first. A code is for one ticket (for example a free private ticket with the number of seats you want to hand out).</p>}
                <p className="text-[11px] font-bold text-gray-400">
                    A free code makes that ticket free; a 50% code takes half off its price (the service fee is added on top as usual). Either way it is limited by the ticket&apos;s own capacity too.
                    A half-price code that someone starts but doesn&apos;t pay for becomes usable again after 15 minutes (or straight away for the same person).
                </p>
            </div>

            {error && (
                <div className="rounded-2xl border border-red-100 bg-red-50 p-4 text-sm font-bold text-red-600">
                    {error}
                    {sql && (
                        <div className="mt-3">
                            <pre className="overflow-x-auto rounded-xl bg-white p-3 text-[11px] font-mono text-gray-700 whitespace-pre-wrap">{sql}</pre>
                            <button onClick={() => copy("sql", sql)} className="mt-2 text-xs font-black underline">{copied === "sql" ? "Copied" : "Copy the SQL"}</button>
                        </div>
                    )}
                </div>
            )}

            {codes === null ? (
                <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-gray-300" /></div>
            ) : codes.length > 0 && (
                <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-black uppercase tracking-widest text-gray-400">{codes.length} codes · {unused} unused</p>
                        {unused > 0 && (
                            <div className="flex flex-wrap gap-2">
                                <button onClick={() => copy("all-codes", unusedOldestFirst.map((c) => c.code).join("\n"))} className="flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-[11px] font-black text-gray-700 hover:bg-gray-50">
                                    {copied === "all-codes" ? <Check className="h-3 w-3 text-green-600" /> : <Copy className="h-3 w-3" />} {copied === "all-codes" ? "Copied" : `Copy all ${unused} unused codes`}
                                </button>
                                {eventTag && (
                                    <button onClick={() => copy("all-links", unusedOldestFirst.map((c) => linkFor(c)).join("\n"))} className="flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-[11px] font-black text-gray-700 hover:bg-gray-50">
                                        {copied === "all-links" ? <Check className="h-3 w-3 text-green-600" /> : <Link2 className="h-3 w-3" />} {copied === "all-links" ? "Copied" : `Copy all ${unused} unused links`}
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                    {codes.map((c) => (
                        <div key={c.id} className={cn("flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-white px-5 py-3", c.state === "available" ? "border-gray-100" : "border-gray-100 opacity-70")}>
                            <div>
                                <div className="flex items-center gap-3">
                                    <span className="font-mono text-base font-black tracking-wider text-gray-900">{c.code}</span>
                                    <span className={cn("rounded-full px-2.5 py-1 text-[9px] font-black uppercase tracking-widest", c.discountPercent === null ? "bg-blue-50 text-blue-600" : "bg-violet-50 text-violet-600")}>
                                        {c.discountPercent === null ? "Free" : `${c.discountPercent}% off`}
                                    </span>
                                    <span className={cn("rounded-full px-2.5 py-1 text-[9px] font-black uppercase tracking-widest", c.state === "available" ? "bg-green-50 text-green-600" : c.state === "used" ? "bg-gray-100 text-gray-500" : "bg-amber-50 text-amber-600")}>
                                        {c.state === "available" ? "Unused" : c.state === "used" ? "Used" : "Expired"}
                                    </span>
                                </div>
                                <p className="mt-0.5 text-[11px] font-bold text-gray-400">
                                    {c.passTitle}{c.note ? ` · ${c.note}` : ""}{c.usedBy ? ` · used by ${c.usedBy}` : ""}
                                </p>
                            </div>
                            <div className="flex items-center gap-2">
                                <button onClick={() => copy(`c${c.id}`, c.code)} className="flex items-center gap-1.5 rounded-lg border border-gray-100 px-3 py-1.5 text-[11px] font-black text-gray-600 hover:bg-gray-50">
                                    {copied === `c${c.id}` ? <Check className="h-3 w-3 text-green-600" /> : <Copy className="h-3 w-3" />} Code
                                </button>
                                {eventTag && (
                                    <button onClick={() => copy(`l${c.id}`, linkFor(c))} className="flex items-center gap-1.5 rounded-lg border border-gray-100 px-3 py-1.5 text-[11px] font-black text-gray-600 hover:bg-gray-50">
                                        {copied === `l${c.id}` ? <Check className="h-3 w-3 text-green-600" /> : <Link2 className="h-3 w-3" />} Link
                                    </button>
                                )}
                                <button onClick={() => remove(c.id)} title="Delete code" className="p-1.5 text-gray-300 hover:text-red-500"><Trash2 className="h-3.5 w-3.5" /></button>
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
