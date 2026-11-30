import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { CHEVRON_PATH, TICKET_PATH } from "@/components/brand/mark";

export const alt = "Avanti: il fascicolo arriva pronto";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// The brand's colours (globals.css): the image is drawn outside the page, without its tokens.
const PAPER = "#f7f8f6";
const INK = "#141b2d";
const INK_2 = "#485067";
const STAMP = "#2440b3";
const MARKER = "#ffe45c";
const OK = "#1d7448";
const DANGER = "#b8322a";
const LINE = "#dde1e3";

/* Subsets of Bricolage Grotesque and Atkinson Hyperlegible Next (SIL OFL 1.1, see _og/README.md):
   the renderer needs TrueType files, and the page's own fonts are WOFF2. */
const font = (file: string) => readFile(join(process.cwd(), "src/app/(site)/_og", file));

const CHECKLIST = [
  { label: "Documenti d’identità", ok: true },
  { label: "Redditi 2025", ok: true },
  { label: "Targa dell’auto", ok: true },
  { label: "Manca: giacenza media 2025", ok: false },
] as const;

/**
 * The landing's hero as a card that still reads as a thumbnail: the title in Bricolage on paper
 * with the highlighter under «pronto.», and the stamp-blue stage with the ticket's notch carrying
 * the operator's dossier. Invented data, as on the page.
 */
export default async function OpenGraphImage() {
  const [display, body, bodyBold] = await Promise.all([
    font("bricolage-grotesque-700.ttf"),
    font("atkinson-hyperlegible-next-400.ttf"),
    font("atkinson-hyperlegible-next-700.ttf"),
  ]);

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        background: PAPER,
        color: INK,
        fontFamily: "Atkinson",
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px 0 64px 72px",
          width: 760,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <svg width="60" height="60" viewBox="0 0 32 32">
            <path d={TICKET_PATH} fill={STAMP} />
            <path
              d={CHEVRON_PATH}
              fill="none"
              stroke={MARKER}
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span
            style={{
              fontFamily: "Bricolage",
              fontSize: 46,
              letterSpacing: "-0.02em",
              lineHeight: 1,
            }}
          >
            Avanti
          </span>
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            fontFamily: "Bricolage",
            fontSize: 104,
            lineHeight: 0.98,
            letterSpacing: "-0.01em",
          }}
        >
          <span>Il fascicolo</span>
          <div style={{ display: "flex" }}>
            <span>arriva&nbsp;</span>
            <div style={{ display: "flex", position: "relative" }}>
              <div
                style={{
                  position: "absolute",
                  left: -6,
                  right: -10,
                  bottom: 10,
                  height: 42,
                  background: MARKER,
                  borderRadius: 6,
                }}
              />
              <span style={{ position: "relative" }}>pronto.</span>
            </div>
          </div>
        </div>

        <span style={{ fontSize: 30, color: INK_2, lineHeight: 1.3 }}>
          Per CAF e patronati. La pratica resta all’operatore.
        </span>
      </div>

      {/* The stage: stamp blue to the edges, the ticket's notch cut into its left side. */}
      <div
        style={{
          display: "flex",
          position: "relative",
          flex: 1,
          background: STAMP,
          borderTopLeftRadius: 36,
          marginTop: 56,
          padding: "72px 0 0 52px",
        }}
      >
        <div
          style={{
            position: "absolute",
            left: -34,
            top: 96,
            width: 68,
            height: 68,
            borderRadius: 34,
            background: PAPER,
          }}
        />
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            width: 420,
            background: "#ffffff",
            borderRadius: 20,
            overflow: "hidden",
          }}
        >
          <div
            style={{
              display: "flex",
              padding: "26px 28px",
              borderBottom: `2px solid ${LINE}`,
              fontFamily: "Bricolage",
              fontSize: 30,
            }}
          >
            Fascicolo per l’operatore
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 18, padding: "26px 28px" }}>
            {CHECKLIST.map((item) => (
              <div
                key={item.label}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 14,
                  fontSize: 25,
                  color: item.ok ? INK_2 : INK,
                  fontWeight: item.ok ? 400 : 700,
                }}
              >
                <svg width="26" height="26" viewBox="0 0 24 24">
                  {item.ok ? (
                    <path
                      d="M4.5 12.5 9.5 17.5 19.5 6.5"
                      fill="none"
                      stroke={OK}
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  ) : (
                    <path
                      d="M12 3v11M12 19.5v.5"
                      fill="none"
                      stroke={DANGER}
                      strokeWidth="3.4"
                      strokeLinecap="round"
                    />
                  )}
                </svg>
                {item.label}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>,
    {
      ...size,
      fonts: [
        { name: "Bricolage", data: display, weight: 700, style: "normal" },
        { name: "Atkinson", data: body, weight: 400, style: "normal" },
        { name: "Atkinson", data: bodyBold, weight: 700, style: "normal" },
      ],
    },
  );
}
