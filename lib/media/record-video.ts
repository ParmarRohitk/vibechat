export const MAX_RECORDING_SECONDS = 120; // 2 minutes
export const VIDEO_CODEC_PREFERENCE = [
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/mp4",
] as const;

export const VIDEO_BITRATE_720P = 2_500_000;
export const VIDEO_BITRATE_1080P = 4_000_000;
export const AUDIO_BITRATE_VIDEO = 128_000;
export const AUDIO_BITRATE_VOICE = 64_000;
export const AUDIO_BITRATE_VOICE_NOISY = 96_000;

export type SelectedCodec = {
  mimeType: string;
  baseType: string;
  ext: string;
};

/**
 * Selects the best supported video codec in strict preference order:
 * VP9+Opus -> VP8+Opus -> MP4.
 */
export function selectVideoCodec(
  isSupported: (mime: string) => boolean = (mime) =>
    typeof MediaRecorder !== "undefined" &&
    typeof MediaRecorder.isTypeSupported === "function" &&
    MediaRecorder.isTypeSupported(mime),
): SelectedCodec {
  for (const candidate of VIDEO_CODEC_PREFERENCE) {
    if (isSupported(candidate)) {
      const baseType = candidate.split(";")[0] ?? "video/webm";
      const ext = baseType === "video/mp4" ? "mp4" : "webm";
      return { mimeType: candidate, baseType, ext };
    }
  }
  return { mimeType: "", baseType: "video/webm", ext: "webm" };
}

/**
 * Selects optimal video bitrate: 4 Mbps only if source is >= 1080p, otherwise 2.5 Mbps (720p).
 */
export function pickVideoBitrate(sourceWidth: number, sourceHeight: number): number {
  const is1080pOrHigher = Math.max(sourceWidth, sourceHeight) >= 1920 || Math.min(sourceWidth, sourceHeight) >= 1080;
  return is1080pOrHigher ? VIDEO_BITRATE_1080P : VIDEO_BITRATE_720P;
}

/**
 * Builds MediaRecorder options with codec, video bitrate, and audio bitrate.
 */
export function buildVideoRecorderOptions(
  sourceWidth: number,
  sourceHeight: number,
  isSupported?: (mime: string) => boolean,
): { options: MediaRecorderOptions; codec: SelectedCodec } {
  const codec = selectVideoCodec(isSupported);
  const options: MediaRecorderOptions = {
    videoBitsPerSecond: pickVideoBitrate(sourceWidth, sourceHeight),
    audioBitsPerSecond: AUDIO_BITRATE_VIDEO,
    ...(codec.mimeType ? { mimeType: codec.mimeType } : {}),
  };
  return { options, codec };
}

/**
 * Builds audio MediaRecorder options: 64 kbps for voice notes, 96 kbps for noisy/music sources.
 */
export function buildAudioRecorderOptions(noisyOrMusic = false): {
  options: MediaRecorderOptions;
  baseType: string;
  ext: string;
} {
  const candidates = [
    { mimeType: "audio/webm;codecs=opus", baseType: "audio/webm", ext: "webm" },
    { mimeType: "audio/webm", baseType: "audio/webm", ext: "webm" },
    { mimeType: "audio/mp4", baseType: "audio/mp4", ext: "m4a" },
    { mimeType: "audio/ogg;codecs=opus", baseType: "audio/ogg", ext: "ogg" },
  ];
  let chosen = { mimeType: "", baseType: "audio/webm", ext: "webm" };
  if (typeof MediaRecorder !== "undefined" && typeof MediaRecorder.isTypeSupported === "function") {
    for (const candidate of candidates) {
      if (MediaRecorder.isTypeSupported(candidate.mimeType)) {
        chosen = candidate;
        break;
      }
    }
  }
  const options: MediaRecorderOptions = {
    audioBitsPerSecond: noisyOrMusic ? AUDIO_BITRATE_VOICE_NOISY : AUDIO_BITRATE_VOICE,
    ...(chosen.mimeType ? { mimeType: chosen.mimeType } : {}),
  };
  return { options, baseType: chosen.baseType, ext: chosen.ext };
}
