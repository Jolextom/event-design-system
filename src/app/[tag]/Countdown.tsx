"use client";

import { useEffect, useState } from "react";
import { formatCountdown } from "@/lib/countdown";

/**
 * A live "Ends in 5h 20m 12s" line. It ticks on its own (so the rest of the page isn't redrawn every second) and tells the
 * page when time is up, so the ticket can switch to "Ended" without a reload.
 */
export function Countdown({ endsAt, onDone, className }: { endsAt: string; onDone?: () => void; className?: string }) {
    const end = Date.parse(endsAt);
    const [left, setLeft] = useState(() => end - Date.now());

    useEffect(() => {
        const tick = () => {
            const l = end - Date.now();
            setLeft(l);
            if (l <= 0) { clearInterval(id); onDone?.(); }
        };
        const id = setInterval(tick, 1000);
        tick();
        return () => clearInterval(id);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [end]);

    const text = formatCountdown(left);
    if (!text) return null;
    return (
        <div className={className} data-testid="countdown">
            Ends in <span style={{ fontVariantNumeric: "tabular-nums" }}>{text}</span>
        </div>
    );
}
