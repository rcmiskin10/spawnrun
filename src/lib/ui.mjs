// Tiny terminal UI helpers — zero deps. Respects NO_COLOR.
const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const c = (code, s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : s);

export const green = (s) => c("32", s);
export const yellow = (s) => c("33", s);
export const red = (s) => c("31", s);
export const dim = (s) => c("2", s);
export const bold = (s) => c("1", s);

export const ok = (msg) => console.log(`  ${green("✓")} ${msg}`);
export const warn = (msg) => console.log(`  ${yellow("⚠")} ${msg}`);
export const bad = (msg) => console.log(`  ${red("✗")} ${msg}`);
export const step = (msg) => console.log(`${bold("▶")} ${msg}`);

export function die(msg, code = 1) {
  console.error(`${red("✗")} ${msg}`);
  process.exit(code);
}
