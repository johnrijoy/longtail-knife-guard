// Prints the sha256 of each study protocol. The hash is the pre-registration:
// it is written to study/FREEZE.md and sent in a devnet Memo BEFORE any results
// are computed. The runner refuses to run if the hash no longer matches.
import { VERSIONS, protocolHash } from "./protocol";

for (const v of Object.values(VERSIONS)) {
  const hash = protocolHash(v);
  console.log(`${v.file}  sha256 ${hash}`);
  console.log(`  memo text: ${v.memo} ${hash}`);
}
console.log('\nDevnet memo (after `solana airdrop 1`): solana transfer --allow-unfunded-recipient --with-memo "<memo text>" <your address> 0 --url devnet');
console.log("Record each signature in study/FREEZE.md.");
