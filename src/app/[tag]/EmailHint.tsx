"use client";

import { suggestEmail } from "@/lib/emailCheck";

/**
 * "Did you mean jane@gmail.com?" under an email box, shown only when the address
 * looks like a typo of a popular provider (gnail.com, gmial.com…). The person can
 * accept the fix or keep what they typed: we never block an unusual address.
 */
export function EmailHint({
    email,
    kept,
    onUse,
    onKeep,
}: {
    email: string;
    kept: boolean;
    onUse: (fixed: string) => void;
    onKeep: () => void;
}) {
    const fix = kept ? null : suggestEmail(email);
    if (!fix) return null;
    return (
        <div
            role="alert"
            data-testid="email-hint"
            className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] leading-snug text-amber-900"
        >
            <p>
                Did you mean <strong className="break-all">{fix}</strong>? Your ticket is sent to this address, so please double-check.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
                <button
                    type="button"
                    onClick={() => onUse(fix)}
                    className="rounded-md bg-amber-900 px-3 py-1.5 text-xs font-semibold text-white"
                >
                    Yes, use this
                </button>
                <button
                    type="button"
                    onClick={onKeep}
                    className="rounded-md border border-amber-400 px-3 py-1.5 text-xs font-semibold text-amber-900"
                >
                    No, mine is correct
                </button>
            </div>
        </div>
    );
}
