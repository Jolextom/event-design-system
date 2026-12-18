/**
 * Turning what the camera read into the guest to check in. No imports: unit-tested directly.
 *
 * A ticket's QR holds the guest's check-in code (their `ref`, like EF-MAIN-CHARACTER-FEST--A1B2C3D4). Some older
 * links hold ".../join/<ref>". Matching used to be "contains either way", so a short or damaged scan could pick the
 * wrong person; now an exact match always wins and a loose match is only accepted when it's unambiguous.
 */

export interface Scannable {
    id: string;
    ref?: string | null;
}

/** The code inside whatever was scanned (a bare code, or a /join/<code> link). */
export function scannedCode(raw: string): string {
    const text = (raw ?? "").trim();
    if (text.includes("/join/")) {
        return text.split("/join/")[1]?.split("?")[0]?.split("#")[0]?.split("/")[0]?.trim() || text;
    }
    return text;
}

export function findGuestByScan<T extends Scannable>(guests: T[], raw: string): T | null {
    const code = scannedCode(raw).toLowerCase();
    if (!code) return null;

    const exact = guests.find((g) => (g.ref && g.ref.toLowerCase() === code) || g.id.toLowerCase() === code);
    if (exact) return exact;

    // A slightly damaged / wrapped code: accept only a long, unambiguous partial match.
    if (code.length < 8) return null;
    const loose = guests.filter((g) => {
        const ref = g.ref?.toLowerCase();
        return !!ref && (ref.includes(code) || code.includes(ref));
    });
    return loose.length === 1 ? loose[0] : null;
}
