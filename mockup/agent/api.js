/*!
 * Robot Workshop
 * Copyright (c) Cliff Pyles
 * Released under the MIT License: https://opensource.org/license/mit
 * Original: https://codepen.io/editor/cliffpyles/pen/01a116e6-c2e5-7496-bc6c-08d5d38311ac
 */

import { GLTFExporter } from "./config.js";

// Format detection (only formats this browser encodes itself are offered)
const STILLS = [
  ["png", "image/png", "PNG"],
  ["webp", "image/webp", "WebP"],
  ["avif", "image/avif", "AVIF"],
];
const MOVIES = [
  ["mp4", "MP4", ["video/mp4;codecs=avc1.42E01E", "video/mp4"]],
  [
    "webm",
    "WebM",
    ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"],
  ],
];

export const detectFormats = () => {
  const probe = document.createElement("canvas");
  probe.width = 2;
  probe.height = 2;
  const canRecord =
    typeof MediaRecorder !== "undefined" &&
    typeof probe.captureStream === "function";
  return {
    still: STILLS.filter(([, mime]) =>
      probe.toDataURL(mime).startsWith(`data:${mime}`),
    ).map(([ext, mime, label]) => ({ ext, mime, label })),
    motion: MOVIES.map(([ext, label, mimes]) => ({
      ext,
      label,
      mime: canRecord && mimes.find((m) => MediaRecorder.isTypeSupported(m)),
    })).filter((f) => f.mime),
  };
};

// Encoders
export const stillBlob = (canvas, mime) =>
  new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) =>
        blob
          ? resolve(blob)
          : reject(new Error("The browser could not encode that image.")),
      mime,
      0.92,
    );
  });

export const movieBlob = (canvas, mime, seconds) =>
  new Promise((resolve, reject) => {
    const stream = canvas.captureStream(30);
    const recorder = new MediaRecorder(stream, {
      mimeType: mime,
      videoBitsPerSecond: 8e6,
    });
    const chunks = [];
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onerror = () =>
      reject(new Error("The recorder stopped before the take finished."));
    recorder.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      const movie = new Blob(chunks, { type: mime.split(";")[0] });
      if (movie.size < 1024)
        reject(new Error("The browser recorded no frames."));
      else resolve(movie);
    };
    recorder.start();
    setTimeout(
      () => recorder.state !== "inactive" && recorder.stop(),
      seconds * 1000,
    );
  });

export const modelBlob = (object) =>
  new Promise((resolve, reject) => {
    new GLTFExporter().parse(
      object,
      (buffer) => resolve(new Blob([buffer], { type: "model/gltf-binary" })),
      reject,
      { binary: true },
    );
  });

export const jsonBlob = (data) =>
  new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });

// Delivery
export const download = (blob, filename) => {
  const link = Object.assign(document.createElement("a"), {
    href: URL.createObjectURL(blob),
    download: filename,
  });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 4000);
};
