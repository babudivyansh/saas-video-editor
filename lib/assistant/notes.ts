/**
 * Earlier replies are sent to the model with a line like
 * `[card: "Delete 1 project": waiting…]` under them (run.ts, toHistory), and
 * now and then it writes one of its own. People never see those.
 */
export const withoutNotes = (text: string) => text.replace(/\s*\[(?:card:|how the cards)[^\]]*(\]|$)/gi, "").trimEnd();
