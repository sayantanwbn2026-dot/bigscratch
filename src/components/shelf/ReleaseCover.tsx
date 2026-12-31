import type { CoverKind } from "./releases";

/* Square release artwork; typography scales with the card (container units). */
export default function ReleaseCover({ kind }: { kind: CoverKind }) {
  switch (kind) {
    case "bigscratch":
      return <div className="rc rc-bigscratch" />;
    case "portrait":
      return (
        <div className="rc rc-portrait">
          <span className="rc-k text-[#F2E5CF]">Single</span>
          <span className="rc-t text-[#F2E5CF] text-[15cqw]">Kolkata<br />FM</span>
        </div>
      );
    case "unreleased":
      return (
        <div className="rc rc-unreleased">
          <span className="rc-k text-[#0b0908]">Unreleased</span>
          <span className="rc-t text-[#0b0908] text-[36cqw]">04</span>
        </div>
      );
    case "live":
      return (
        <div className="rc rc-live">
          <span className="rc-k text-[#0b0908]">Live, 2023</span>
          <span className="rc-wave" />
          <span className="rc-t text-[#0b0908] text-[13cqw]">Live /<br />Archive</span>
        </div>
      );
    case "night":
      return (
        <div className="rc rc-night">
          <span className="rc-k text-[#F2E5CF]">Side B</span>
          <span className="rc-t text-[#F2E5CF] text-[15cqw]">Night<br />Tape</span>
        </div>
      );
    case "signal":
      return (
        <div className="rc rc-signal">
          <span className="rc-k text-[#FF6A16]">EP, 2022</span>
          <span className="rc-t text-[#F2E5CF] text-[13cqw]">Signal /<br />Noise</span>
        </div>
      );
    case "bloom":
      return (
        <div className="rc rc-bloom">
          <span className="rc-k text-[#0b0908]">Single</span>
          <span className="rc-t text-[#0b0908] text-[14cqw]">Static<br />Bloom</span>
        </div>
      );
  }
}
