/**
 * Email sanity checks, shared by the registration page, the server checkout and
 * the dashboard.
 *
 * Two different jobs:
 *  - emailProblem():  the address can't possibly work (space, no "@", no ".com"…).
 *                     Always a hard stop; the message says what to fix.
 *  - suggestEmail():  the address is well-formed but looks like a typo of a
 *                     popular provider ("gnail.com", "gmial.com", "yahoo.con").
 *                     NEVER a hard stop on its own: the page asks "Did you mean…?"
 *                     and the person can keep what they typed (people do use odd domains).
 *
 * No imports on purpose: this file is loaded by the unit tests directly.
 */

/** Popular providers we compare against. Short ones (live.com, me.com…) are left out: too easy to false-flag. */
const KNOWN_DOMAINS = [
    "gmail.com",
    "yahoo.com",
    "yahoo.co.uk",
    "hotmail.com",
    "outlook.com",
    "icloud.com",
    "ymail.com",
    "googlemail.com",
    "protonmail.com",
];

/** Endings that are nearly always a slip for ".com". */
const COM_TYPOS = new Set(["con", "comm", "cmo", "ocm", "vom", "xom", "cim", "coom"]);

export function cleanEmail(raw: string | null | undefined): string {
    return (raw || "").trim().toLowerCase();
}

/** A plain-English reason the address can't work, or null when it looks usable. */
export function emailProblem(raw: string | null | undefined): string | null {
    const email = (raw || "").trim();
    if (!email) return "Email is required";
    if (/\s/.test(email)) return "An email address can't have spaces in it. Please check it.";
    const at = email.indexOf("@");
    if (at === -1) return "That email is missing the @ sign.";
    if (email.indexOf("@", at + 1) !== -1) return "That email has more than one @ sign.";
    const local = email.slice(0, at);
    const domain = email.slice(at + 1);
    if (!local) return "That email is missing the part before the @.";
    if (/[,;:<>()[\]\\"]/.test(email)) return "That email has a character that isn't allowed (like a comma). Please check it.";
    if (local.startsWith(".") || local.endsWith(".") || local.includes("..")) return "That email doesn't look right. Please check it.";
    if (!domain.includes(".")) return "That email is missing the ending (like .com). Please check it.";
    if (domain.startsWith(".") || domain.endsWith(".") || domain.includes("..") || domain.startsWith("-")) {
        return "That email doesn't look right. Please check it.";
    }
    const tld = domain.slice(domain.lastIndexOf(".") + 1);
    if (tld.length < 2 || /^\d+$/.test(tld)) return "That email's ending doesn't look right. Please check it.";
    if (email.length > 254) return "That email is too long.";
    return null;
}

/** Edit distance counting a swap of two neighbouring letters ("gmial") as ONE slip. */
function distance(a: string, b: string): number {
    const d: number[][] = [];
    for (let i = 0; i <= a.length; i++) {
        d[i] = [i];
    }
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
        for (let j = 1; j <= b.length; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
                d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
            }
        }
    }
    return d[a.length][b.length];
}

/**
 * If the address looks like a typo of a popular provider, the corrected address
 * ("jane@gnail.com" → "jane@gmail.com"); otherwise null. Only ever called for
 * addresses that already pass emailProblem(); returns null for anything else.
 */
export function suggestEmail(raw: string | null | undefined): string | null {
    const email = cleanEmail(raw);
    if (emailProblem(email)) return null;
    const at = email.indexOf("@");
    const local = email.slice(0, at);
    const domain = email.slice(at + 1);
    if (KNOWN_DOMAINS.includes(domain)) return null; // exactly right

    // 1) one slip away from a popular provider: gnail.com, gmial.com, gmail.co, gmaill.com, yaho.com…
    let best: string | null = null;
    for (const known of KNOWN_DOMAINS) {
        if (distance(domain, known) === 1) {
            best = known;
            break;
        }
    }
    if (best) return `${local}@${best}`;

    // 2) any other domain ending in a slipped ".com" (company.con → company.com)
    const dot = domain.lastIndexOf(".");
    if (dot > 0 && COM_TYPOS.has(domain.slice(dot + 1))) return `${local}@${domain.slice(0, dot)}.com`;
    return null;
}

/** For the dashboard: why an existing guest's email deserves a second look, or null when it looks fine. */
export function emailWarning(raw: string | null | undefined): string | null {
    const problem = emailProblem(raw);
    if (problem) return problem;
    const fix = suggestEmail(raw);
    return fix ? `Looks like a typo. Did they mean ${fix}?` : null;
}
