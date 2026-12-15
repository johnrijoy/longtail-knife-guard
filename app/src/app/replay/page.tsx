import Replay from "@/components/Replay";

export const metadata = { title: "Knife Guard: replay on real rugs" };

export default function ReplayPage() {
  return (
    <>
      <h1>Replay: would the guard have saved you?</h1>
      <p className="lead">
        A pre-registered backwards study on real PumpSwap and Meteora DAMM v2 pools. Rules frozen before any result was
        computed; inputs cached so anyone can re-run it without a key.
      </p>
      <Replay />
    </>
  );
}
