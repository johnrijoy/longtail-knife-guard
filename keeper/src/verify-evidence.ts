// Re-check a keeper decision without trusting the keeper.
//   npm run verify-evidence -w keeper                 # every bundle in evidence/devnet/
//   npm run verify-evidence -w keeper -- <file.json>  # one bundle
//   npm run verify-evidence -w keeper -- --tx <sig>   # just print the evidence_hash a devnet tx recorded
// For a bundle it checks: the raw CoinGecko bodies hash to the recorded sha256s,
// the attested price and reserve are what CoinGecko returned, the three lines hash
// to the evidence hash, and the devnet transaction's BidClosed event carries that
// same hash. Needs no API key and no private key.
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import * as anchor from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";
import { checkEvidence, evidenceDir, loadDevnetState, programFor, explorerTx, type EvidenceBundle } from "@kg/shared";

const EventParser = (anchor as any).EventParser ?? (anchor as any).default.EventParser;

async function onChainHash(sig: string): Promise<{ bid: string; status: string; hash: string } | null> {
  const st = loadDevnetState();
  const program = programFor(new PublicKey(st.keeper), st);
  const tx = await program.provider.connection.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  if (!tx) throw new Error(`transaction ${sig} not found on devnet`);
  const parser = new EventParser(program.programId, program.coder);
  for (const ev of parser.parseLogs(tx.meta?.logMessages ?? [])) {
    if (ev.name === "bidClosed" || ev.name === "BidClosed") {
      return {
        bid: ev.data.bid.toBase58(),
        status: Object.keys(ev.data.status)[0],
        hash: Buffer.from(ev.data.evidenceHash ?? ev.data.evidence_hash).toString("hex"),
      };
    }
  }
  return null;
}

async function verifyFile(path: string): Promise<boolean> {
  const b = JSON.parse(readFileSync(path, "utf8")) as EvidenceBundle;
  const errs = checkEvidence(b);
  if (b.network === "devnet") {
    try {
      const ev = await onChainHash(b.tx);
      if (!ev) errs.push("no BidClosed event in the transaction");
      else {
        if (ev.hash !== b.evidenceHash) errs.push(`on-chain evidence_hash ${ev.hash} differs from the bundle`);
        if (b.bidAccount && ev.bid !== b.bidAccount) errs.push(`on-chain bid ${ev.bid} differs from the bundle`);
      }
    } catch (e) {
      errs.push(`could not read the devnet tx: ${String(e)}`);
    }
  }
  const name = `${b.action} of bid ${b.bidAccount ?? "?"} at ${new Date(b.observedTs * 1000).toISOString()}`;
  if (errs.length === 0) {
    console.log(`OK   ${name}\n     price $${b.priceUsd}, reserve $${b.reserveUsd}, hash ${b.evidenceHash.slice(0, 16)}…\n     ${explorerTx(b.tx)}`);
    return true;
  }
  console.log(`FAIL ${name}`);
  for (const e of errs) console.log(`     - ${e}`);
  return false;
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === "--tx") {
    const ev = await onChainHash(args[1]);
    console.log(ev ? `bid ${ev.bid} ${ev.status}, evidence_hash ${ev.hash}` : "no BidClosed event in that transaction");
    return;
  }
  const files = args.length
    ? args.map((a) => resolve(a))
    : existsSync(evidenceDir())
      ? readdirSync(evidenceDir()).filter((f) => f.endsWith(".json")).map((f) => resolve(evidenceDir(), f))
      : [];
  if (files.length === 0) {
    console.log(`No evidence bundles in ${evidenceDir()} yet (the keeper writes one per fill or refund).`);
    return;
  }
  let ok = true;
  for (const f of files) ok = (await verifyFile(f)) && ok;
  process.exitCode = ok ? 0 : 1;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
