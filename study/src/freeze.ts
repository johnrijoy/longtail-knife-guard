import { existsSync, readFileSync } from "node:fs";
import { FREEZE_PATH, protocolHash, type StudyVersion } from "./protocol";

/** Refuse to collect or compute anything unless the protocol file matches a hash recorded in FREEZE.md. */
export function checkFreeze(v: StudyVersion): string {
  if (!existsSync(FREEZE_PATH)) {
    console.error("Protocol not frozen. Run `npm run hash -w study` and write study/FREEZE.md first.");
    process.exit(1);
  }
  const frozen = readFileSync(FREEZE_PATH, "utf8");
  const now = protocolHash(v);
  if (!frozen.includes(`${v.memo} ${now}`)) {
    console.error(`${v.file} does not match the hash frozen for ${v.memo} in FREEZE.md (now ${now}). Refusing to run.`);
    process.exit(1);
  }
  return now;
}
