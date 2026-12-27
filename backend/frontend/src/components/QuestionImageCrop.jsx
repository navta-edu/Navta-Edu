import { useEffect, useRef, useState } from "react";
import { cropEdges, cropImageFile, imagePoint } from "../utils/questionImageEdits";

const full = { left: 0, top: 0, right: 100, bottom: 100 };

export default function QuestionImageCrop({ image, onApply, onCancel }) {
  const dialog = useRef(null);
  const source = useRef(null);
  const drag = useRef(null);
  const [edges, setEdges] = useState(full);
  const [src, setSrc] = useState("");
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    const local = image.file && URL.createObjectURL(image.file);
    setSrc(local || image.url);
    return () => {
      node.close();
      if (local) URL.revokeObjectURL(local);
    };
  }, [image.file, image.url]);

  function select(event, start = false) {
    if (!ready || busy) return;
    const node = event.currentTarget;
    const point = imagePoint(event, node.getBoundingClientRect());
    if (start && !drag.current) {
      node.setPointerCapture(event.pointerId);
      drag.current = { point, id: event.pointerId };
      setError("");
    }
    if (drag.current?.id !== event.pointerId) return;
    setEdges(cropEdges(drag.current.point, point));
    if (event.type === "pointerup") drag.current = null;
  }

  async function apply() {
    if (busy || !ready) return;
    setBusy(true);
    try {
      await onApply(await cropImageFile(source.current, edges));
    } catch (failure) {
      setError(failure.name === "SecurityError" ? "Replace this image with the original file to crop it." : failure.message);
      setBusy(false);
    }
  }

  const width = edges.right - edges.left;
  const height = edges.bottom - edges.top;
  return (
    <dialog ref={dialog} aria-label="Crop question image"
      onCancel={event => { event.stopPropagation(); event.preventDefault(); if (!busy) onCancel(); }}
      className="m-auto w-[min(42rem,calc(100%-2rem))] max-h-[90vh] overflow-auto rounded-2xl bg-white p-4 text-slate-900 shadow-xl backdrop:bg-slate-950/70 dark:bg-slate-900 dark:text-white">
      <h3 className="text-lg font-bold">Crop image</h3>
      <p className="mb-3 text-sm">Drag around the part you want to keep, or adjust the four edges below.</p>
      {src && (
        <div className="relative mx-auto w-fit max-w-full touch-none select-none overflow-hidden bg-white"
          onPointerDown={event => select(event, true)} onPointerMove={select} onPointerUp={select}
          onPointerCancel={() => { drag.current = null; }}>
          <img ref={source} src={src} crossOrigin="anonymous" alt={image.altText || "Question image to crop"}
            className="block max-h-[48vh] max-w-full cursor-crosshair" draggable={false}
            onLoad={() => setReady(true)}
            onError={() => setError("The browser could not load this image for cropping. Replace it with the original file first.")} />
          {ready && <div className="pointer-events-none absolute border-2 border-sky-500" style={{
            top: edges.top + "%", left: edges.left + "%", width: width + "%", height: height + "%",
            boxShadow: "0 0 0 100vmax rgba(0,0,0,0.5)",
          }} />}
        </div>
      )}
      <div className="my-3 grid grid-cols-2 gap-3">
        {Object.keys(full).map(edge => (
          <label key={edge} className="flex min-w-0 flex-col text-sm capitalize">
            {edge} · {Math.round(edges[edge])}%
            <input type="range" className="w-full" min={0} max={100} step="any" value={edges[edge]} disabled={busy || !ready}
              onChange={event => setEdges({ ...edges, [edge]: Number(event.target.value) })} />
          </label>
        ))}
      </div>
      {error && <p role="alert" className="my-2 text-sm text-rose-700 dark:text-rose-300">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="admin-navta-secondary-button" onClick={onCancel} disabled={busy}>Cancel</button>
        <button type="button" className="admin-navta-secondary-button" onClick={() => { setEdges(full); setError(""); }} disabled={busy || !ready}>Reset crop</button>
        <button type="button" className="rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
          disabled={busy || !ready || width <= 0 || height <= 0 || (width === 100 && height === 100)} onClick={apply}>
          {busy ? "Cropping…" : "Apply crop"}
        </button>
      </div>
    </dialog>
  );
}
