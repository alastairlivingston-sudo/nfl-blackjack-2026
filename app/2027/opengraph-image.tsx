import { ImageResponse } from "next/og";
import { NEXT_SEASON } from "@/lib/season";

export const alt = `Touchdown Blackjack: ${NEXT_SEASON} sign-ups are open`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Card shown when /2027 is shared on X. Satori can't read CSS variables, so colours mirror design/theme.css. */
export default function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: 80,
          background: "#0e0d1e",
          color: "#f4f4fd",
        }}
      >
        <div style={{ fontSize: 36, color: "#8d65f5" }}>Touchdown Blackjack</div>
        <div style={{ fontSize: 92, marginTop: 24, lineHeight: 1.1 }}>{`${NEXT_SEASON} sign-ups are open`}</div>
        <div style={{ fontSize: 40, marginTop: 32, color: "#a6a5ba" }}>
          Pick 5 NFL players. Hit exactly 21 non-passing touchdowns.
        </div>
      </div>
    ),
    size,
  );
}
