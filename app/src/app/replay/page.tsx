import Replay from "@/components/Replay";

export const metadata = { title: "Knife Guard: replay on real rugs" };

export default function ReplayPage() {
  return (
    <>
      <h1>
        Would the guard<br />
        <span style={{ color: "var(--shield)" }}>have saved you?</span>
      </h1>
      <p className="lead">Real rugs on PumpSwap and Meteora. Rules frozen on Solana before any result was computed.</p>
      <Replay />
    </>
  );
}
