import { useState } from "react";
import Tesseract from "tesseract.js";

// ── Smart Parser ──────────────────────────────────────────────────────────────
function parseLabel(text) {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);

  // ── Split To / From blocks ──
  const fromIdx = lines.findIndex((l) => /^from\s*:/i.test(l));
  const toLines = fromIdx > 0 ? lines.slice(0, fromIdx) : lines;
  const fromLines = fromIdx >= 0 ? lines.slice(fromIdx) : [];

  const toText = toLines.join(" ");
  const fromText = fromLines.join(" ");

  // ── Phone numbers ──
  // Match 10-digit numbers starting with 6-9, ignore surrounding text
  const allPhones = [...text.matchAll(/\b([6-9]\d{9})\b/g)].map((m) => m[1]);
  const uniquePhones = [...new Set(allPhones)];

  const receiverPhone =
    uniquePhones.find((p) => toText.includes(p)) || uniquePhones[0] || "";
  const senderPhone =
    uniquePhones.find((p) => fromText.includes(p)) ||
    uniquePhones.find((p) => p !== receiverPhone) || "";

  // ── Docket number ──
  // Rules:
  //  1. Must be: 1-2 UPPERCASE letters + 7-13 digits
  //  2. The digit part must NOT equal any phone number
  //  3. Scan line by line and token by token
  const knownPhoneDigits = new Set(uniquePhones);
  let docket = "";

  for (const line of lines) {
    const tokens = line.split(/\s+/);
    for (let i = 0; i < tokens.length; i++) {
      // Try single token and merged pair (OCR sometimes splits "A" "1000008913")
      const attempts = [tokens[i]];
      if (i + 1 < tokens.length) attempts.push(tokens[i] + tokens[i + 1]);

      for (const raw of attempts) {
        const t = raw.replace(/[^A-Z0-9]/g, ""); // strip non-alphanumeric
        if (/^[A-Z]{1,2}\d{7,13}$/.test(t)) {
          const digits = t.replace(/^[A-Z]+/, "");
          // Reject if digit portion matches a phone number
          if (!knownPhoneDigits.has(digits)) {
            docket = t;
            break;
          }
        }
      }
      if (docket) break;
    }
    if (docket) break;
  }

  // ── Names ──
  // Receiver: first non-"To" line in To block
  const receiverName =
    toLines.find((l) => !/^to[,:\s]/i.test(l) && !/^\d/.test(l) && l.length > 2) || "";

  // Sender: text after "From:" on same line, or next meaningful line
  let senderName = "";
  if (fromLines.length > 0) {
    const firstFrom = fromLines[0].replace(/^from\s*:\s*/i, "").trim();
    senderName = firstFrom || fromLines[1] || "";
  }

  // ── Addresses ──
  const receiverAddress = toLines
    .filter((l) => !/^to[,:\s]/i.test(l) && l !== receiverName)
    .filter((l) => !/\b[6-9]\d{9}\b/.test(l)) // exclude phone lines
    .join(", ");

  const senderAddress = fromLines
    .slice(1)
    .filter((l) => !/\b[6-9]\d{9}\b/.test(l))
    .join(", ");

  return {
    receiverName,
    receiverPhone,
    receiverAddress,
    senderName,
    senderPhone,
    senderAddress,
    docketNumber: docket,
  };
}

// ── Main App ──────────────────────────────────────────────────────────────────
export default function App() {
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState([]);
  const [previews, setPreviews] = useState([]);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState("");

  const handleFiles = async (files) => {
    const arr = Array.from(files);
    setPreviews(arr.map((f) => URL.createObjectURL(f)));
    setResults([]);
    setLoading(true);
    setProgress(0);

    const data = [];
    for (let i = 0; i < arr.length; i++) {
      setStatus(`Reading label ${i + 1} of ${arr.length}...`);

      const { data: { text } } = await Tesseract.recognize(arr[i], "eng", {
        logger: (m) => {
          if (m.status === "recognizing text") {
            const pct = Math.round(((i + m.progress) / arr.length) * 100);
            setProgress(pct);
          }
        },
      });

      data.push(parseLabel(text));
    }

    setResults(data);
    setProgress(100);
    setStatus(`Done! ${arr.length} label(s) processed.`);
    setLoading(false);
  };

  const downloadCSV = () => {
    const headers = [
      "Receiver Name", "Receiver Phone", 
      "Sender Name", "Sender Phone",  "Docket Number",
    ];
    const rows = results.map((r) =>
      [r.receiverName, r.receiverPhone, 
       r.senderName, r.senderPhone,  r.docketNumber]
        .map((v) => `"${(v || "").replace(/"/g, '""')}"`)
        .join(",")
    );
    const blob = new Blob([[headers.join(","), ...rows].join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "courier_labels.csv";
    a.click();
  };

  const resetAll = () => {
    setResults([]);
    setPreviews([]);
    setProgress(0);
    setStatus("");
  };

  return (
    <div style={S.root}>
      <div style={S.header}>
        <div style={S.headerIcon}>📦</div>
        <div>
          <h1 style={S.title}>Courier OCR</h1>
     
        </div>
      </div>

      {/* Upload */}
      <label style={S.uploadZone} htmlFor="fileInput">
        <span style={{ fontSize: 30, display: "block", marginBottom: 8 }}>🖼️</span>
        <p style={S.uploadTitle}>Drop courier label images here</p>
        <p style={S.uploadSub}>JPG, PNG — multiple files allowed</p>
        <span style={S.uploadBtn}>Choose Files</span>
        <input
          id="fileInput" type="file" multiple accept="image/*"
          style={{ display: "none" }}
          onChange={(e) => handleFiles(e.target.files)}
        />
      </label>

      {/* Progress */}
      {(loading || status) && (
        <>
          <p style={S.statusText}>{status}</p>
          <div style={S.track}>
            <div style={{ ...S.fill, width: `${progress}%` }} />
          </div>
        </>
      )}

      {/* Previews */}
      {previews.length > 0 && (
        <div style={S.previewGrid}>
          {previews.map((src, i) => (
            <img key={i} src={src} alt="" style={S.previewImg} />
          ))}
        </div>
      )}

      {/* Cards */}
      {results.map((r, i) => (
        <div key={i} style={S.card}>
          <div style={S.cardHead}>
            <span style={S.badge}>Shipment #{i + 1}</span>
            {r.docketNumber
              ? <span style={S.docketBadge}>🔖 {r.docketNumber}</span>
              : <span style={S.docketEmpty}>Docket not found</span>}
          </div>

          <div style={S.grid2}>
            <div style={S.box}>
              <p style={S.boxLabel}>Receiver (To)</p>
              <p style={S.boxName}>{r.receiverName || "—"}</p>
              {r.receiverAddress && <p style={S.boxAddr}>{r.receiverAddress}</p>}
              {r.receiverPhone && (
                <div style={S.chip}>
                  <span style={{ ...S.dot, background: "#10b981" }} />
                  {r.receiverPhone}
                </div>
              )}
            </div>
            <div style={S.box}>
              <p style={S.boxLabel}>Sender (From)</p>
              <p style={S.boxName}>{r.senderName || "—"}</p>
              {r.senderAddress && <p style={S.boxAddr}>{r.senderAddress}</p>}
              {r.senderPhone && (
                <div style={S.chip}>
                  <span style={{ ...S.dot, background: "#f59e0b" }} />
                  {r.senderPhone}
                </div>
              )}
            </div>
          </div>
        </div>
      ))}

      {results.length > 0 && (
        <div style={S.actions}>
          <button style={S.btnDl} onClick={downloadCSV}>⬇ Download CSV</button>
          <button style={S.btnReset} onClick={resetAll}>↺ Reset</button>
        </div>
      )}
    </div>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────
const S = {
  root: { minHeight: "100vh", background: "black", color: "#f1f5f9", padding: "40px 24px", fontFamily: "'Segoe UI', system-ui, sans-serif", maxWidth: 760, margin: "0 auto" },
  header: { display: "flex", alignItems: "center", gap: 14, marginBottom: 32 },
  headerIcon: { width: 48, height: 48, borderRadius: 12, background: "#1e40af", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 22 },
  title: { fontSize: 26, fontWeight: 800, margin: 0, color: "#f1f5f9" },
  sub: { fontSize: 12, color: "#22c55e", margin: 0, fontWeight: 600 },
  uploadZone: { display: "block", border: "1.5px dashed #334155", borderRadius: 16, background: "#0f172a", padding: "36px 20px", textAlign: "center", marginBottom: 20, cursor: "pointer" },
  uploadTitle: { fontSize: 15, fontWeight: 700, color: "#f1f5f9", margin: "0 0 4px" },
  uploadSub: { fontSize: 13, color: "#64748b", margin: "0 0 14px" },
  uploadBtn: { display: "inline-block", padding: "9px 20px", background: "#1d4ed8", color: "#bfdbfe", borderRadius: 10, fontSize: 13, fontWeight: 700 },
  statusText: { fontSize: 12, color: "#94a3b8", fontFamily: "monospace", margin: "0 0 6px" },
  track: { height: 5, borderRadius: 4, background: "#1e293b", overflow: "hidden", marginBottom: 20 },
  fill: { height: "100%", background: "#3b82f6", borderRadius: 4, transition: "width 0.3s" },
  previewGrid: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", gap: 10, marginBottom: 20 },
  previewImg: { width: "100%", height: 86, objectFit: "cover", borderRadius: 10, border: "0.5px solid #1e293b" },
  card: { background: "#0f172a", border: "0.5px solid #1e293b", borderRadius: 16, padding: "1.2rem", marginBottom: 14 },
  cardHead: { display: "flex", alignItems: "center", gap: 10, paddingBottom: 12, borderBottom: "0.5px solid #1e293b", marginBottom: 12 },
  badge: { fontSize: 12, fontWeight: 700, color: "#94a3b8" },
  docketBadge: { marginLeft: "auto", background: "#052e16", color: "#4ade80", fontSize: 11, fontWeight: 700, padding: "4px 12px", borderRadius: 8, fontFamily: "monospace", letterSpacing: "1px" },
  docketEmpty: { marginLeft: "auto", background: "#1c1917", color: "#78716c", fontSize: 11, padding: "4px 12px", borderRadius: 8 },
  grid2: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 },
  box: { background: "#020617", border: "0.5px solid #1e293b", borderRadius: 10, padding: "0.8rem" },
  boxLabel: { fontSize: 10, fontWeight: 700, letterSpacing: "1px", textTransform: "uppercase", color: "#475569", margin: "0 0 5px" },
  boxName: { fontSize: 14, fontWeight: 700, color: "#f1f5f9", margin: "0 0 4px", lineHeight: 1.3 },
  boxAddr: { fontSize: 11, color: "#64748b", margin: "0 0 8px", lineHeight: 1.5 },
  chip: { display: "inline-flex", alignItems: "center", gap: 6, background: "#0f172a", border: "0.5px solid #334155", borderRadius: 8, padding: "4px 10px", fontFamily: "monospace", fontSize: 12, fontWeight: 600, color: "#e2e8f0" },
  dot: { width: 8, height: 8, borderRadius: "50%", flexShrink: 0 },
  actions: { display: "flex", gap: 12, marginTop: 8 },
  btnDl: { flex: 1, padding: "12px", background: "#052e16", color: "#4ade80", border: "none", borderRadius: 10, fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" },
  btnReset: { padding: "12px 20px", background: "#0f172a", color: "#64748b", border: "0.5px solid #1e293b", borderRadius: 10, fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" },
};